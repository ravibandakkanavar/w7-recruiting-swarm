import "server-only";
import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { db, logEvent } from "./db";
import { applications, candidates, interviews, jobs, queueJobs, recruiters } from "./schema";
import { generateDraft } from "./outreach";
import { sendMail } from "./email";
import { emailMode } from "./env";
import { RateLimited } from "./llm";

type Claimed = { id: string; org_id: string; kind: string; payload: { application_id: string }; attempts: number; max_attempts: number };

async function drain(max: number) {
  let done = 0;
  for (; done < max; done++) {
    const rows = (await db().execute(sql`
      UPDATE queue_jobs SET status='running', locked_at=now(), attempts=attempts+1, updated_at=now()
      WHERE id=(SELECT id FROM queue_jobs WHERE kind LIKE 'web.%' AND ((status='queued' AND run_after<=now()) OR (status='running' AND locked_at<now()-interval '5 minutes'))
        ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id, org_id, kind, payload, attempts, max_attempts`)) as unknown as Claimed[];
    const j = rows[0];
    if (!j) break;
    try {
      if (j.kind === "web.draft_outreach") await generateDraft(j.org_id, j.payload.application_id, "outreach");
      await db().update(queueJobs).set({ status: "done", lastError: null, updatedAt: new Date() }).where(eq(queueJobs.id, Number(j.id)));
    } catch (e) {
      if (e instanceof RateLimited) { // wait as asked, without using up an attempt, and stop this round
        await db().update(queueJobs).set({ status: "queued", attempts: j.attempts - 1, lastError: e.message, runAfter: new Date(Date.now() + e.seconds * 1000), updatedAt: new Date() }).where(eq(queueJobs.id, Number(j.id)));
        break;
      }
      const msg = e instanceof Error ? e.message.slice(0, 200) : "failed", final = j.attempts >= j.max_attempts;
      await db().update(queueJobs).set({ status: final ? "failed" : "queued", lastError: msg, runAfter: new Date(Date.now() + 20_000 * 2 ** j.attempts), updatedAt: new Date() }).where(eq(queueJobs.id, Number(j.id)));
      if (final) {
        await db().update(applications).set({ lastError: `Draft failed: ${msg}` }).where(eq(applications.id, j.payload.application_id));
        await logEvent(db(), j.payload.application_id, "outreach", "failed", { error: msg }).catch(() => {});
      }
    }
  }
  return done;
}

async function reminders(now: Date) {
  if (emailMode() === "manual") return 0; // Google Calendar still notifies attendees itself
  let sent = 0;
  for (const [hours, col, key] of [[24, interviews.reminder24hAt, "reminder24hAt"], [1, interviews.reminder1hAt, "reminder1hAt"]] as const) {
    const due = await db().select({ iv: interviews, cand: candidates, job: jobs, r: recruiters }).from(interviews)
      .innerJoin(applications, eq(applications.id, interviews.applicationId)).innerJoin(candidates, eq(candidates.id, applications.candidateId))
      .innerJoin(jobs, eq(jobs.id, applications.jobId)).innerJoin(recruiters, eq(recruiters.id, interviews.recruiterId))
      // the 24h reminder is pointless once the 1h one is due
      .where(and(eq(interviews.status, "booked"), eq(interviews.remindersOn, true), isNull(col), lte(interviews.startAt, new Date(+now + hours * 3600_000)), gt(interviews.startAt, new Date(+now + (hours === 24 ? 3600_000 : 0))))).limit(20);
    for (const { iv, cand, job, r } of due) {
      if (!cand.email) continue;
      const claim = await db().update(interviews).set({ [key]: now }).where(and(eq(interviews.id, iv.id), isNull(col), eq(interviews.status, "booked"))).returning({ id: interviews.id });
      if (!claim.length) continue;
      const when = DateTime.fromJSDate(iv.startAt!).setZone(iv.candidateTimezone ?? r.timezone).toFormat("cccc d LLLL, HH:mm ZZZZ");
      try {
        await sendMail({
          to: cand.email, toName: cand.name, replyTo: r.email || undefined, fromName: r.name || "Recruiting", subject: `Reminder: ${job.title} interview, ${when}`,
          text: `Hi ${cand.name?.split(" ")[0] ?? "there"},\n\nA reminder that your ${job.title} interview is on ${when}.${iv.meetUrl ? `\n\nJoin: ${iv.meetUrl}` : ""}\n\nIf you need to change it, just reply.\n\n${r.name}`,
          idempotencyKey: `${iv.id}-${hours}h`,
        });
        await logEvent(db(), iv.applicationId, "scheduler", `reminder_${hours}h_sent`);
        sent++;
      } catch {
        await db().update(interviews).set({ [key]: null }).where(eq(interviews.id, iv.id)); // retried next tick; the idempotency key guards duplicates
      }
    }
  }
  return sent;
}
/** A crash between claiming a slot and creating its calendar event would hold the slot forever; release it. */
async function releaseStale() {
  await db().execute(sql`UPDATE interviews SET status='proposed', start_at=NULL, end_at=NULL WHERE status='booked' AND gcal_event_id IS NULL AND updated_at < now() - interval '10 minutes'`);
}
export async function tick() {
  await releaseStale();
  return { reminders: await reminders(new Date()), drafts: await drain(3) };
}
