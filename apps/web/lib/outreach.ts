import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, logEvent } from "./db";
import { applications, interviews, outreach, type Recruiter } from "./schema";
import { appContext, outreachContext } from "./queries";
import { draftEmail, reviewDraft, type DraftInput } from "./llm";
import { LINK, normaliseDraft } from "./draft-check";
import { newToken, sha256 } from "./crypto";
import { SendError, sendMail } from "./email";
import { appUrl, emailMode } from "./env";
import { calendarReady } from "./gcal";

const DRAFTABLE = ["scored", "draft_ready"] as const;
type Ctx = NonNullable<Awaited<ReturnType<typeof appContext>>>;

export function draftInput({ cand, job, owner }: Ctx): DraftInput {
  return {
    firstName: cand.name?.split(/\s+/)[0] ?? "there", skills: cand.skills, yearsExp: cand.yearsExp,
    experience: cand.experience.slice(0, 4).map((e) => ({ title: e.title, company: e.company, summary: e.summary.slice(0, 500) })),
    jobTitle: job.title, jobDescription: job.description, mustHave: job.mustHaveSkills,
    recruiterName: owner.name || "The hiring team", companyName: owner.companyName, tone: owner.companyTone,
  };
}
export async function generateDraft(orgId: string, applicationId: string, actor: string) {
  const ctx = await appContext(orgId, applicationId);
  if (!ctx || !DRAFTABLE.includes(ctx.app.stage as never)) return;
  const input = draftInput(ctx), d = await draftEmail(input), body = normaliseDraft(d.body), warnings = reviewDraft(body, input);
  await db().transaction(async (tx) => {
    // the LLM call took seconds: re-check that a human has not moved the card meanwhile
    const [live] = await tx.select({ stage: applications.stage }).from(applications).where(eq(applications.id, applicationId)).for("update");
    if (!live || !DRAFTABLE.includes(live.stage as never)) return;
    await tx.update(outreach).set({ status: "discarded" }).where(and(eq(outreach.applicationId, applicationId), eq(outreach.status, "draft")));
    await tx.insert(outreach).values({ applicationId, subject: d.subject, body, personalisationPoints: d.personalisation_points, warnings, model: d.model });
    await tx.update(applications).set({ stage: "draft_ready", lastError: null, updatedAt: new Date() }).where(eq(applications.id, applicationId));
    await logEvent(tx, applicationId, actor, "draft_created", { model: d.model, warnings: warnings.length });
  });
}

/** Approve and send. The status flip is the lock: two clicks cannot send two emails. */
export async function approveAndSend(me: Recruiter, outreachId: string): Promise<{ ok: boolean; message: string; copy?: string }> {
  const ctx = await outreachContext(me.orgId, outreachId);
  if (!ctx) return { ok: false, message: "Not found" };
  const { o, app, cand, job, owner } = ctx;
  if (!cand.email) return { ok: false, message: "This candidate has no email address. Add one on their profile first." };
  if (!calendarReady(owner)) return { ok: false, message: "The job owner has not connected Google Calendar, so the booking link would not work." };
  if (o.body.split(LINK).length !== 2) return { ok: false, message: `The email must contain ${LINK} exactly once.` };

  const token = newToken();
  const claimed = await db().transaction(async (tx) => {
    const [a] = await tx.select().from(applications).where(eq(applications.id, app.id)).for("update");
    if (!["draft_ready", "approved"].includes(a.stage)) return false;
    const c = await tx.update(outreach).set({ status: "approved", lastError: null, updatedAt: new Date() })
      .where(and(eq(outreach.id, o.id), eq(outreach.status, "draft"))).returning({ id: outreach.id });
    if (!c.length) return false;
    await tx.update(interviews).set({ status: "cancelled" }).where(and(eq(interviews.applicationId, app.id), eq(interviews.status, "proposed")));
    await tx.insert(interviews).values({ applicationId: app.id, recruiterId: owner.id, bookingTokenHash: sha256(token), tokenExpiresAt: new Date(Date.now() + 14 * 86400_000) });
    await tx.update(applications).set({ stage: "approved", updatedAt: new Date() }).where(eq(applications.id, app.id));
    await logEvent(tx, app.id, `recruiter:${me.id}`, "approved");
    return true;
  });
  if (!claimed) return { ok: false, message: "This draft was already approved or changed." };

  if (emailMode() === "manual") {
    await markSent(app.id, o.id, null, `recruiter:${me.id}`, "email_handed_over");
    return { ok: true, message: `Approved. Send this to ${cand.email} yourself.`, copy: `Subject: ${o.subject}\n\n${o.body.replace(LINK, `${appUrl()}/book/${token}`)}` };
  }
  let msgId: string;
  try {
    msgId = await sendMail({
      to: cand.email, toName: cand.name, replyTo: owner.email || undefined, fromName: owner.name || owner.companyName || "Recruiting",
      subject: o.subject, text: o.body.replace(LINK, `${appUrl()}/book/${token}`), idempotencyKey: o.id,
    });
  } catch (e) {
    const definite = !(e instanceof SendError) || e.definite, msg = e instanceof Error ? e.message : "Send failed";
    await db().transaction(async (tx) => {
      // Refused: safe to go back to draft. Unknown outcome: stay approved so nobody re-sends blindly.
      await tx.update(outreach).set({ status: definite ? "draft" : "approved", lastError: msg }).where(eq(outreach.id, o.id));
      await tx.update(applications).set({ stage: definite ? "draft_ready" : "approved", lastError: msg, updatedAt: new Date() }).where(eq(applications.id, app.id));
      if (definite) await tx.update(interviews).set({ status: "cancelled" }).where(and(eq(interviews.applicationId, app.id), eq(interviews.status, "proposed")));
      await logEvent(tx, app.id, "email", "send_failed", { error: msg, outcome: definite ? "not sent" : "unknown" });
    });
    return { ok: false, message: definite ? `Not sent: ${msg}` : `${msg}. It may or may not have been sent; check Brevo's log before marking it.` };
  }
  await markSent(app.id, o.id, msgId, "email");
  return { ok: true, message: `Sent to ${cand.email} for ${job.title}.` };
}
export async function markSent(appId: string, outreachId: string, msgId: string | null, actor: string, type = "email_sent") {
  await db().transaction(async (tx) => {
    const r = await tx.update(outreach).set({ status: "sent", providerMsgId: msgId, sentAt: new Date(), lastError: null }).where(and(eq(outreach.id, outreachId), eq(outreach.status, "approved"))).returning({ id: outreach.id });
    if (!r.length) return;
    await tx.update(applications).set({ stage: "contacted", lastError: null, updatedAt: new Date() }).where(and(eq(applications.id, appId), inArray(applications.stage, ["approved"])));
    await logEvent(tx, appId, actor, type);
  });
}

/** Only a hash of each booking link is stored, so a lost one is replaced, and the old one stops working. */
export async function reissueLink(me: Recruiter, outreachId: string): Promise<{ ok: boolean; message: string; copy?: string }> {
  const ctx = await outreachContext(me.orgId, outreachId);
  if (!ctx) return { ok: false, message: "Not found" };
  const token = newToken();
  const done = await db().transaction(async (tx) => {
    const [a] = await tx.select().from(applications).where(eq(applications.id, ctx.app.id)).for("update");
    if (a.stage !== "contacted") return false;
    // same row lock a booking takes, so a link being used right now is not replaced
    const old = await tx.update(interviews).set({ status: "cancelled" }).where(and(eq(interviews.applicationId, a.id), eq(interviews.status, "proposed"))).returning({ id: interviews.id });
    const booked = await tx.select({ id: interviews.id }).from(interviews).where(and(eq(interviews.applicationId, a.id), eq(interviews.status, "booked")));
    if (booked.length && !old.length) return false;
    await tx.insert(interviews).values({ applicationId: a.id, recruiterId: ctx.owner.id, bookingTokenHash: sha256(token), tokenExpiresAt: new Date(Date.now() + 14 * 86400_000) });
    await logEvent(tx, a.id, `recruiter:${me.id}`, "booking_link_replaced");
    return true;
  });
  return done ? { ok: true, message: "New link. The previous one no longer works.", copy: `${appUrl()}/book/${token}` } : { ok: false, message: "A new link can only be made while waiting for a booking." };
}
