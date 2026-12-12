"use server";
import { and, desc, eq, gt } from "drizzle-orm";
import { redirect } from "next/navigation";
import { IANAZone } from "luxon";
import { z } from "zod";
import { requireRecruiter } from "@/lib/auth";
import { db, enqueue, logEvent } from "@/lib/db";
import { applications, candidates, interviews, jobs, outreach, recruiters } from "@/lib/schema";
import { approveAndSend, draftInput, generateDraft, markSent, reissueLink } from "@/lib/outreach";
import { reviewDraft } from "@/lib/llm";
import { appContext, outreachContext } from "@/lib/queries";
import { canDrag, STAGES, type Stage } from "@/lib/stages";
import { deleteEvent } from "@/lib/gcal";
import { deleteResume } from "@/lib/storage";
import type { Result } from "@/components/client";

const Id = z.uuid();
const bad = (message: string): Result => ({ ok: false, message });
const list = (s: string) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 60);

const JobForm = z.object({
  title: z.string().trim().min(2).max(150), description: z.string().trim().min(30, "Describe the role in at least 30 characters").max(10_000),
  must_have: z.string().max(1500), min_years: z.coerce.number().min(0).max(50), threshold: z.coerce.number().min(0).max(100),
});
export async function saveJob(id: string | null, f: FormData): Promise<Result> {
  const me = await requireRecruiter(), p = JobForm.safeParse(Object.fromEntries(f));
  if (!p.success) return bad(p.error.issues[0].message);
  const v = { title: p.data.title, description: p.data.description, mustHaveSkills: list(p.data.must_have), minYearsExp: p.data.min_years, draftThreshold: p.data.threshold / 100, updatedAt: new Date() };
  const jid = await db().transaction(async (tx) => {
    const [j] = id
      ? await tx.update(jobs).set({ ...v, embedding: null }).where(and(eq(jobs.id, Id.parse(id)), eq(jobs.orgId, me.orgId))).returning({ id: jobs.id })
      : await tx.insert(jobs).values({ ...v, orgId: me.orgId, createdBy: me.id }).returning({ id: jobs.id });
    if (j) await enqueue(tx, me.orgId, "worker.embed_job", { job_id: j.id }, `embed_job:${j.id}`);
    return j?.id;
  });
  if (!jid) return bad("Job not found");
  redirect(`/jobs/${jid}/pipeline`);
}

export async function moveStage(applicationId: string, to: Stage): Promise<Result> {
  const me = await requireRecruiter();
  if (!Id.safeParse(applicationId).success || !STAGES.includes(to)) return bad("Bad request");
  return db().transaction(async (tx) => {
    const [a] = await tx.select().from(applications).where(and(eq(applications.id, applicationId), eq(applications.orgId, me.orgId))).for("update");
    if (!a) return bad("Not found");
    const v = canDrag(a.stage, to);
    if (!v.ok) return bad(v.why);
    if (to === "scored" && a.fitScore === null) return bad("This candidate has not been scored yet");
    if (to === "rejected") {
      await tx.update(outreach).set({ status: "discarded" }).where(and(eq(outreach.applicationId, a.id), eq(outreach.status, "draft")));
      await tx.update(interviews).set({ status: "cancelled" }).where(and(eq(interviews.applicationId, a.id), eq(interviews.status, "proposed")));
    }
    await tx.update(applications).set({ stage: to, lastError: null, updatedAt: new Date() }).where(eq(applications.id, a.id));
    await logEvent(tx, a.id, `recruiter:${me.id}`, "stage_changed", { from: a.stage, to });
    return { ok: true };
  });
}

export async function requestDraft(applicationId: string): Promise<Result> {
  const me = await requireRecruiter();
  const ctx = await appContext(me.orgId, Id.parse(applicationId));
  if (!ctx) return bad("Not found");
  if (!["scored", "draft_ready"].includes(ctx.app.stage)) return bad("A draft can only be made after scoring and before sending");
  try { await generateDraft(me.orgId, applicationId, `recruiter:${me.id}`); } catch (e) { return bad(e instanceof Error ? e.message : "Draft failed"); }
  return { ok: true };
}
export async function openDraft(applicationId: string): Promise<Result> {
  const r = await requestDraft(applicationId);
  if (!r.ok) return r;
  const me = await requireRecruiter(), ctx = await appContext(me.orgId, applicationId);
  if (!ctx) return bad("Not found");
  const [o] = await db().select({ id: outreach.id }).from(outreach).where(and(eq(outreach.applicationId, applicationId), eq(outreach.status, "draft"))).orderBy(desc(outreach.createdAt)).limit(1);
  if (o) redirect(`/outreach/${o.id}`);
  return r;
}
export async function regenerate(outreachId: string): Promise<Result> {
  const me = await requireRecruiter(), ctx = await outreachContext(me.orgId, Id.parse(outreachId));
  if (!ctx || ctx.o.status !== "draft") return bad("Only a draft can be regenerated");
  return openDraft(ctx.app.id);
}
export async function saveDraft(outreachId: string, f: FormData): Promise<Result> {
  const me = await requireRecruiter(), ctx = await outreachContext(me.orgId, Id.parse(outreachId));
  const p = z.object({ subject: z.string().trim().min(3).max(150).refine((s) => !/[\r\n]/.test(s)), body: z.string().trim().min(20).max(5000) }).safeParse(Object.fromEntries(f));
  if (!ctx) return bad("Not found");
  if (!p.success) return bad("Subject (3+ characters) and body (20+ characters) are required");
  const r = await db().update(outreach).set({ ...p.data, warnings: reviewDraft(p.data.body, draftInput(ctx)), updatedAt: new Date() }).where(and(eq(outreach.id, outreachId), eq(outreach.status, "draft"))).returning({ id: outreach.id });
  if (!r.length) return bad("This email is no longer a draft");
  await logEvent(db(), ctx.app.id, `recruiter:${me.id}`, "draft_edited");
  return { ok: true, message: "Saved" };
}
export async function sendOutreach(outreachId: string): Promise<Result> { return approveAndSend(await requireRecruiter(), Id.parse(outreachId)); }
export async function newBookingLink(outreachId: string): Promise<Result> { return reissueLink(await requireRecruiter(), Id.parse(outreachId)); }
export async function resolveUnknown(outreachId: string, wasSent: boolean): Promise<Result> {
  const me = await requireRecruiter(), ctx = await outreachContext(me.orgId, Id.parse(outreachId));
  if (!ctx || ctx.o.status !== "approved") return bad("Nothing to resolve");
  if (wasSent) await markSent(ctx.app.id, outreachId, null, `recruiter:${me.id}`);
  else await db().transaction(async (tx) => {
    await tx.update(outreach).set({ status: "draft", lastError: null }).where(eq(outreach.id, outreachId));
    await tx.update(interviews).set({ status: "cancelled" }).where(and(eq(interviews.applicationId, ctx.app.id), eq(interviews.status, "proposed")));
    await tx.update(applications).set({ stage: "draft_ready", lastError: null }).where(eq(applications.id, ctx.app.id));
    await logEvent(tx, ctx.app.id, `recruiter:${me.id}`, "marked_not_sent");
  });
  return { ok: true };
}
export async function markReplied(outreachId: string): Promise<Result> {
  const me = await requireRecruiter(), ctx = await outreachContext(me.orgId, Id.parse(outreachId));
  if (!ctx || ctx.o.status !== "sent") return bad("Only a sent email can be marked as replied");
  await db().update(outreach).set({ status: "replied", repliedAt: new Date() }).where(eq(outreach.id, outreachId));
  await logEvent(db(), ctx.app.id, `recruiter:${me.id}`, "replied");
  return { ok: true };
}

const CandForm = z.object({
  name: z.string().trim().max(120), email: z.union([z.literal(""), z.email("Enter a valid email address")]), phone: z.string().trim().max(40), location: z.string().trim().max(120),
  skills: z.string().max(3000), years_exp: z.coerce.number().min(0).max(60),
});
export async function saveCandidate(id: string, f: FormData): Promise<Result> {
  const me = await requireRecruiter(), p = CandForm.safeParse(Object.fromEntries(f));
  if (!p.success) return bad(p.error.issues[0].message);
  const d = p.data;
  return db().transaction(async (tx) => {
    const [c] = await tx.update(candidates).set({ name: d.name || null, email: d.email || null, phone: d.phone || null, location: d.location || null, skills: list(d.skills), yearsExp: d.years_exp, updatedAt: new Date() })
      .where(and(eq(candidates.id, Id.parse(id)), eq(candidates.orgId, me.orgId))).returning({ id: candidates.id });
    if (!c) return bad("Not found");
    for (const a of await tx.update(applications).set({ lastError: null }).where(and(eq(applications.candidateId, id), eq(applications.orgId, me.orgId))).returning({ id: applications.id, stage: applications.stage })) {
      await logEvent(tx, a.id, `recruiter:${me.id}`, "profile_edited");
      if (a.stage === "new") await tx.update(applications).set({ stage: "parsed" }).where(eq(applications.id, a.id));
    }
    await enqueue(tx, me.orgId, "worker.embed_candidate", { candidate_id: id }, `embed_candidate:${id}`);
    return { ok: true, message: "Saved. Rescoring…" };
  });
}
export async function addToJob(jobId: string, candidateId: string): Promise<Result> {
  const me = await requireRecruiter();
  const [j] = await db().select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, Id.parse(jobId)), eq(jobs.orgId, me.orgId)));
  const [c] = await db().select({ id: candidates.id }).from(candidates).where(and(eq(candidates.id, Id.parse(candidateId)), eq(candidates.orgId, me.orgId)));
  if (!j || !c) return bad("Not found");
  await db().transaction(async (tx) => {
    const [a] = await tx.insert(applications).values({ orgId: me.orgId, jobId, candidateId, stage: "parsed" }).onConflictDoNothing().returning({ id: applications.id });
    if (!a) return;
    await logEvent(tx, a.id, `recruiter:${me.id}`, "added_from_matches");
    await enqueue(tx, me.orgId, "worker.score", { application_id: a.id }, `score:${a.id}`);
  });
  return { ok: true, message: "Added" };
}
/** GDPR erasure: file first, then rows (applications, outreach, interviews and events cascade). */
export async function deleteCandidate(id: string): Promise<Result> {
  const me = await requireRecruiter();
  const [c] = await db().select().from(candidates).where(and(eq(candidates.id, Id.parse(id)), eq(candidates.orgId, me.orgId)));
  if (!c) return bad("Not found");
  const future = await db().select({ id: interviews.id }).from(interviews).innerJoin(applications, eq(applications.id, interviews.applicationId))
    .where(and(eq(applications.candidateId, id), eq(interviews.status, "booked"), gt(interviews.startAt, new Date()))).limit(1);
  if (future.length) return bad("Cancel the upcoming interview first, so the calendar invite is removed too");
  if (c.resumePath) await deleteResume(c.resumePath);
  await db().delete(candidates).where(and(eq(candidates.id, id), eq(candidates.orgId, me.orgId)));
  return { ok: true };
}
export async function setOutcome(interviewId: string, status: "attended" | "no_show"): Promise<Result> {
  const me = await requireRecruiter();
  if (!["attended", "no_show"].includes(status)) return bad("Bad request");
  const [x] = await db().select({ iv: interviews, app: applications }).from(interviews).innerJoin(applications, eq(applications.id, interviews.applicationId)).where(and(eq(interviews.id, Id.parse(interviewId)), eq(applications.orgId, me.orgId)));
  if (!x || !["booked", "attended", "no_show"].includes(x.iv.status) || !x.iv.startAt) return bad("No booked interview");
  if (x.iv.startAt > new Date()) return bad("The interview has not started yet");
  await db().update(interviews).set({ status }).where(eq(interviews.id, interviewId));
  if (status === "attended") await db().update(applications).set({ stage: "interviewed" }).where(and(eq(applications.id, x.app.id), eq(applications.stage, "scheduled")));
  await logEvent(db(), x.app.id, `recruiter:${me.id}`, status);
  return { ok: true };
}
export async function cancelInterview(interviewId: string): Promise<Result> {
  const me = await requireRecruiter();
  const [x] = await db().select({ iv: interviews, app: applications, r: recruiters }).from(interviews).innerJoin(applications, eq(applications.id, interviews.applicationId)).innerJoin(recruiters, eq(recruiters.id, interviews.recruiterId))
    .where(and(eq(interviews.id, Id.parse(interviewId)), eq(applications.orgId, me.orgId)));
  if (!x || x.iv.status !== "booked") return bad("No booked interview");
  try { if (x.iv.gcalEventId) await deleteEvent(x.r, x.iv.gcalEventId); } catch (e) { return bad(`Calendar event was not removed: ${e instanceof Error ? e.message : "error"}`); }
  await db().transaction(async (tx) => {
    await tx.update(interviews).set({ status: "cancelled" }).where(eq(interviews.id, interviewId));
    await tx.update(applications).set({ stage: "rejected", updatedAt: new Date() }).where(eq(applications.id, x.app.id));
    await logEvent(tx, x.app.id, `recruiter:${me.id}`, "interview_cancelled");
  });
  return { ok: true };
}
const Settings = z.object({
  name: z.string().trim().min(1).max(100), email: z.email(), company_name: z.string().trim().max(100), company_tone: z.string().trim().min(2).max(200),
  timezone: z.string().refine((z) => IANAZone.isValidZone(z), "Unknown timezone, use a name like Asia/Kolkata"),
  work_start: z.coerce.number().int().min(0).max(23), work_end: z.coerce.number().int().min(1).max(24), minutes: z.coerce.number().int().min(15).max(180), reminders: z.string().optional(),
}).refine((s) => (s.work_end - s.work_start) * 60 >= s.minutes, "Working hours must fit at least one interview");
export async function saveSettings(f: FormData): Promise<Result> {
  const me = await requireRecruiter(), p = Settings.safeParse(Object.fromEntries(f));
  if (!p.success) return bad(p.error.issues[0].message);
  const s = p.data;
  await db().update(recruiters).set({ name: s.name, email: s.email, companyName: s.company_name, companyTone: s.company_tone, timezone: s.timezone, workStartHour: s.work_start, workEndHour: s.work_end, interviewMinutes: s.minutes, remindersEnabled: s.reminders === "on" }).where(eq(recruiters.id, me.id));
  return { ok: true, message: "Saved" };
}
export async function disconnectGoogle(): Promise<Result> {
  const me = await requireRecruiter();
  await db().update(recruiters).set({ googleRefreshTokenEnc: null, googleEmail: null }).where(eq(recruiters.id, me.id));
  return { ok: true };
}
