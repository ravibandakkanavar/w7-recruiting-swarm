import "server-only";
import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { db, logEvent } from "./db";
import { applications, candidates, interviews, jobs, recruiters, type Recruiter } from "./schema";
import { sha256 } from "./crypto";
import { deleteEvent, eventIdFor, freeBusy, insertEvent } from "./gcal";
import { DAYS_AHEAD, offerSlots, openSlots } from "./slots";

export async function findBooking(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return null;
  return (await db().select({ iv: interviews, app: applications, cand: candidates, job: jobs, r: recruiters }).from(interviews)
    .innerJoin(applications, eq(applications.id, interviews.applicationId)).innerJoin(candidates, eq(candidates.id, applications.candidateId))
    .innerJoin(jobs, eq(jobs.id, applications.jobId)).innerJoin(recruiters, eq(recruiters.id, interviews.recruiterId))
    .where(eq(interviews.bookingTokenHash, sha256(token))).limit(1))[0] ?? null;
}
export type Booking = NonNullable<Awaited<ReturnType<typeof findBooking>>>;

export function bookingState(b: Booking, now = new Date()): "open" | "booked" | "closed" {
  if (b.iv.status === "booked" && b.iv.gcalEventId) return "booked";
  if (b.iv.status === "proposed" && b.iv.tokenExpiresAt > now && ["approved", "contacted"].includes(b.app.stage)) return "open";
  return "closed";
}
async function allOpen(r: Recruiter, now: Date) {
  const to = new Date(+now + (DAYS_AHEAD + 2) * 86400_000);
  const [g, mine] = await Promise.all([
    freeBusy(r, now, to),
    db().select({ start: interviews.startAt, end: interviews.endAt }).from(interviews).where(and(eq(interviews.recruiterId, r.id), eq(interviews.status, "booked"), gt(interviews.endAt, now))),
  ]);
  return openSlots(r, [...g, ...mine.map((m) => ({ start: m.start!, end: m.end! }))], now);
}
export async function slotsFor(b: Booking, now = new Date()) {
  return offerSlots(await allOpen(b.r, now), b.r.timezone);
}

export async function book(token: string, startIso: string, tz: string): Promise<{ ok: boolean; message: string }> {
  const b = await findBooking(token), now = new Date();
  if (!b || bookingState(b, now) !== "open") return { ok: false, message: "This booking link is no longer active." };
  if (!b.cand.email) return { ok: false, message: "We could not book this. Please reply to the email instead." };
  const start = new Date(startIso), end = new Date(+start + b.r.interviewMinutes * 60_000);
  const taken = { ok: false, message: "That time was just taken. Please choose another." };
  if (Number.isNaN(+start) || !(await allOpen(b.r, now)).some((s) => +s === +start)) return taken;

  const eventId = eventIdFor(b.iv.id, start);
  // Claim in the database first. The advisory lock serialises bookings per recruiter, so two candidates cannot take one slot.
  const claimed = await db().transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${b.r.id}, 1))`);
    const clash = await tx.select({ id: interviews.id }).from(interviews)
      .where(and(eq(interviews.recruiterId, b.r.id), eq(interviews.status, "booked"), lt(interviews.startAt, end), gt(interviews.endAt, start), ne(interviews.id, b.iv.id))).limit(1);
    if (clash.length) return false;
    return (await tx.update(interviews).set({ status: "booked", startAt: start, endAt: end, candidateTimezone: tz, remindersOn: b.r.remindersEnabled, updatedAt: now })
      .where(and(eq(interviews.id, b.iv.id), eq(interviews.status, "proposed"))).returning({ id: interviews.id })).length > 0;
  });
  if (!claimed) return taken;
  try {
    const company = b.r.companyName || b.r.name;
    const { meetUrl } = await insertEvent(b.r, { eventId, summary: `${b.job.title} interview: ${b.cand.name ?? "candidate"} and ${company}`, description: `Interview for ${b.job.title}.`, start, end, attendee: b.cand.email });
    await db().transaction(async (tx) => {
      await tx.update(interviews).set({ gcalEventId: eventId, meetUrl }).where(eq(interviews.id, b.iv.id));
      await tx.update(applications).set({ stage: "scheduled", lastError: null, updatedAt: new Date() }).where(eq(applications.id, b.app.id));
      await logEvent(tx, b.app.id, "scheduler", "interview_booked", { start: start.toISOString() });
    });
    return { ok: true, message: "Booked" };
  } catch (e) {
    // Best effort: if the insert succeeded but we lost the reply, remove it before releasing the slot.
    await deleteEvent(b.r, eventId).catch(() => {});
    await db().update(interviews).set({ status: "proposed", startAt: null, endAt: null }).where(and(eq(interviews.id, b.iv.id), sql`${interviews.gcalEventId} IS NULL`));
    await db().update(applications).set({ lastError: "Booking failed: check the Google Calendar connection" }).where(eq(applications.id, b.app.id));
    console.error("booking failed", e instanceof Error ? e.message : "unknown");
    return { ok: false, message: "We could not reach the calendar. Please try again in a minute." };
  }
}
