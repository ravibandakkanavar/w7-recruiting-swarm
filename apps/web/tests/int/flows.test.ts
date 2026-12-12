import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { sha256, newToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import * as t from "@/lib/schema";
import { approveAndSend, reissueLink } from "@/lib/outreach";
import { book, findBooking, slotsFor } from "@/lib/booking";
import { tick } from "@/lib/tick";
import { POST as brevo } from "@/app/api/webhooks/brevo/route";
import { LINK } from "@/lib/draft-check";

const SECRET = "s".repeat(32), url = process.env.TEST_DATABASE_URL ?? "";
beforeAll(() => {
  if (!/\/test$/.test(url)) throw new Error("TEST_DATABASE_URL must point at a database named 'test'");
  Object.assign(process.env, { DATABASE_URL: url, ALLOW_FAKES: "1", LLM_PROVIDER: "fake", TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"), BREVO_WEBHOOK_SECRET: SECRET, LOCAL_DIR: mkdtempSync(path.join(tmpdir(), "rs-")) });
  for (const k of ["BREVO_API_KEY", "BREVO_SENDER_EMAIL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GROQ_API_KEY", "VERCEL"]) delete process.env[k];
});
let r: t.Recruiter, job: string;
beforeEach(async () => {
  // queue_jobs is the only table a tick reads globally
  await db().delete(t.queueJobs);
  [r] = await db().insert(t.recruiters).values({ clerkUserId: randomUUID(), orgId: randomUUID(), name: "R", email: "r@example.com" }).returning();
  [{ id: job }] = await db().insert(t.jobs).values({ orgId: r.orgId, title: "Engineer", description: "x".repeat(40), createdBy: r.id }).returning({ id: t.jobs.id });
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.BREVO_API_KEY; delete process.env.BREVO_SENDER_EMAIL; });

async function app(stage: "draft_ready" | "contacted" | "scored") {
  const [c] = await db().insert(t.candidates).values({ orgId: r.orgId, name: "Cee Dee", email: "c@example.com", skills: ["Go"] }).returning();
  const [a] = await db().insert(t.applications).values({ orgId: r.orgId, jobId: job, candidateId: c.id, stage }).returning();
  return a;
}
async function draft() {
  const a = await app("draft_ready");
  const [o] = await db().insert(t.outreach).values({ applicationId: a.id, subject: "Hello", body: `Hi ${LINK}` }).returning();
  return { a, o };
}
async function invite() {
  const a = await app("contacted"), token = newToken();
  const [iv] = await db().insert(t.interviews).values({ applicationId: a.id, recruiterId: r.id, bookingTokenHash: sha256(token), tokenExpiresAt: new Date(Date.now() + 86400_000) }).returning();
  return { a, iv, token };
}
const stageOf = async (id: string) => (await db().select().from(t.applications).where(eq(t.applications.id, id)))[0].stage;
const mail = async (id: string) => (await db().select().from(t.outreach).where(eq(t.outreach.id, id)))[0];
function brevoApi(fn: () => Response | Promise<Response>) {
  process.env.BREVO_API_KEY = "k"; process.env.BREVO_SENDER_EMAIL = "s@example.com";
  const f = vi.fn(fn); vi.stubGlobal("fetch", f); return f;
}

it("five simultaneous approvals send one email", async () => {
  const { a, o } = await draft(), f = brevoApi(() => Response.json({ messageId: "<m1>" }, { status: 201 }));
  const res = await Promise.all(Array.from({ length: 5 }, () => approveAndSend(r, o.id)));
  expect(res.filter((x) => x.ok).length).toBe(1); expect(f).toHaveBeenCalledTimes(1);
  expect(await stageOf(a.id)).toBe("contacted"); expect((await mail(o.id)).providerMsgId).toBe("<m1>");
});
it("a refused email returns to draft and kills the booking link", async () => {
  const { a, o } = await draft(); brevoApi(() => new Response("", { status: 400 }));
  expect((await approveAndSend(r, o.id)).ok).toBe(false);
  expect((await mail(o.id)).status).toBe("draft"); expect(await stageOf(a.id)).toBe("draft_ready");
  expect((await db().select().from(t.interviews).where(eq(t.interviews.applicationId, a.id)))[0].status).toBe("cancelled");
});
it("an unknown outcome is never re-sent automatically", async () => {
  const { a, o } = await draft(), f = brevoApi(() => { throw new Error("timeout"); });
  await approveAndSend(r, o.id); expect((await approveAndSend(r, o.id)).ok).toBe(false);
  expect(f).toHaveBeenCalledTimes(1); expect((await mail(o.id)).status).toBe("approved"); expect(await stageOf(a.id)).toBe("approved");
});
it("without an email provider, approval hands over the email once, with a working link", async () => {
  process.env.EMAIL_MODE = "manual";
  try {
    const { a, o } = await draft(), f = vi.fn(); vi.stubGlobal("fetch", f);
    const tok = (s: string) => s.match(/\/book\/([\w-]{43})/)![1];
    const x = await approveAndSend(r, o.id), first = tok(x.copy!);
    expect(f).not.toHaveBeenCalled(); expect(await stageOf(a.id)).toBe("contacted");
    expect((await approveAndSend(r, o.id)).copy).toBeUndefined();
    const second = tok((await reissueLink(r, o.id)).copy!);
    expect((await reissueLink({ ...r, orgId: "x" }, o.id)).ok).toBe(false);
    const slot = (await slotsFor((await findBooking(second))!))[0].toISOString();
    expect((await book(first, slot, "UTC")).ok).toBe(false); expect((await book(second, slot, "UTC")).ok).toBe(true);
    expect((await reissueLink(r, o.id)).ok).toBe(false);
  } finally { delete process.env.EMAIL_MODE; }
});
it("another org cannot send", async () => {
  const { o } = await draft();
  expect((await approveAndSend({ ...r, orgId: "x" }, o.id)).message).toBe("Not found");
});
it("two candidates racing for one slot: one wins", async () => {
  const x = await invite(), y = await invite(), slot = (await slotsFor((await findBooking(x.token))!))[0].toISOString();
  const res = await Promise.all([book(x.token, slot, "UTC"), book(y.token, slot, "UTC")]);
  expect(res.filter((q) => q.ok).length).toBe(1); expect(res.find((q) => !q.ok)!.message).toMatch(/taken/);
  expect([await stageOf(x.a.id), await stageOf(y.a.id)].sort()).toEqual(["contacted", "scheduled"]);
  expect((await slotsFor((await findBooking(y.token))!)).map((s) => s.toISOString())).not.toContain(slot);
});
it("rejects times that were never offered, expired links and reuse", async () => {
  const x = await invite();
  expect((await book(x.token, new Date(Date.now() + 40 * 86400_000).toISOString(), "UTC")).ok).toBe(false);
  const slot = (await slotsFor((await findBooking(x.token))!))[0].toISOString();
  await db().update(t.interviews).set({ tokenExpiresAt: new Date(0) }).where(eq(t.interviews.id, x.iv.id));
  expect((await book(x.token, slot, "UTC")).ok).toBe(false);
  expect(await findBooking("nope")).toBeNull();
});
it("a calendar failure releases the slot", async () => {
  const x = await invite(), slot = (await slotsFor((await findBooking(x.token))!))[0].toISOString();
  const gcal = await import("@/lib/gcal"); const spy = vi.spyOn(gcal, "insertEvent").mockRejectedValueOnce(new Error("down"));
  const first = await book(x.token, slot, "UTC"); spy.mockRestore();
  expect(first.ok).toBe(false);
  expect((await book(x.token, slot, "UTC")).ok).toBe(true);
});
it("sends each reminder once, only when on", async () => {
  const x = await invite(), y = await invite(), soon = (h: number) => ({ status: "booked" as const, gcalEventId: "e", startAt: new Date(Date.now() + h * 3600_000), endAt: new Date(Date.now() + (h + .5) * 3600_000) });
  await db().update(t.interviews).set(soon(20)).where(eq(t.interviews.id, x.iv.id));
  await db().update(t.interviews).set({ ...soon(20), remindersOn: false }).where(eq(t.interviews.id, y.iv.id));
  await Promise.all([tick(), tick()]); await tick();
  const log = async (id: string) => (await db().select().from(t.eventsLog).where(eq(t.eventsLog.applicationId, id)).orderBy(t.eventsLog.id)).map((e) => e.type);
  expect(await log(x.a.id)).toEqual(["reminder_24h_sent"]); expect(await log(y.a.id)).toEqual([]);
  await db().update(t.interviews).set(soon(0.5)).where(eq(t.interviews.id, x.iv.id)); await tick(); await tick();
  expect(await log(x.a.id)).toEqual(["reminder_24h_sent", "reminder_1h_sent"]);
});
it("drafts a queued job, once, and not for a rejected candidate", async () => {
  const a = await app("scored"), b = await app("scored");
  await db().update(t.applications).set({ stage: "rejected" }).where(eq(t.applications.id, b.id));
  for (const id of [a.id, b.id]) await db().insert(t.queueJobs).values({ orgId: r.orgId, kind: "web.draft_outreach", payload: { application_id: id } });
  await Promise.all([tick(), tick()]);
  expect((await db().select().from(t.outreach).where(eq(t.outreach.applicationId, a.id))).length).toBe(1);
  expect(await stageOf(a.id)).toBe("draft_ready"); expect(await stageOf(b.id)).toBe("rejected");
});
it("a rate limit delays a draft without using up an attempt", async () => {
  const a = await app("scored");
  await db().insert(t.queueJobs).values({ orgId: r.orgId, kind: "web.draft_outreach", payload: { application_id: a.id } });
  process.env.LLM_PROVIDER = "groq"; process.env.GROQ_API_KEY = "k";
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 429, headers: { "retry-after": "40" } })));
  await tick(); process.env.LLM_PROVIDER = "fake"; delete process.env.GROQ_API_KEY;
  const [q] = await db().select().from(t.queueJobs);
  expect(q.status).toBe("queued"); expect(q.attempts).toBe(0); expect(+q.runAfter - Date.now()).toBeGreaterThan(30_000);
  expect(await stageOf(a.id)).toBe("scored");
});
it("webhook: needs the secret, ignores duplicates, tracks opens and bounces", async () => {
  const { a, o } = await draft(), id = `<${randomUUID()}>`;
  await db().update(t.outreach).set({ status: "sent", providerMsgId: id }).where(eq(t.outreach.id, o.id));
  const send = (event: string, auth = `Bearer ${SECRET}`) => brevo(new Request("http://x", { method: "POST", headers: { authorization: auth }, body: JSON.stringify({ event, "message-id": id, ts_event: 1 }) }));
  expect((await send("opened", "Bearer no")).status).toBe(401); expect((await mail(o.id)).openedAt).toBeNull();
  await send("opened"); const at = (await mail(o.id)).openedAt; expect(at).not.toBeNull();
  await send("opened"); await send("unique_opened"); expect((await mail(o.id)).openedAt).toEqual(at);
  await send("hard_bounce"); expect((await mail(o.id)).lastError).toMatch(/hard bounce/);
  expect((await db().select().from(t.eventsLog).where(eq(t.eventsLog.applicationId, a.id)).orderBy(t.eventsLog.id)).map((e) => e.type)).toEqual(["email_opened", "hard_bounce"]);
});
