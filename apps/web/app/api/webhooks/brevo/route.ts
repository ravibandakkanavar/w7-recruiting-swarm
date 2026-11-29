import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { bearerOk, sha256 } from "@/lib/crypto";
import { db, logEvent } from "@/lib/db";
import { applications, outreach, webhookEvents } from "@/lib/schema";

const Ev = z.object({ event: z.string(), "message-id": z.string(), ts_event: z.number().optional(), date: z.string().optional() });
const BAD = new Set(["hard_bounce", "soft_bounce", "blocked", "spam", "invalid_email", "error", "complaint", "unsubscribed"]);
/** Brevo does not sign webhooks; configure its "token" authentication, which sends a bearer token. */
export async function POST(req: Request) {
  if (!bearerOk(req.headers.get("authorization"), process.env.BREVO_WEBHOOK_SECRET)) return new Response("Unauthorized", { status: 401 });
  const raw = await req.json().catch(() => null);
  for (const item of Array.isArray(raw) ? raw.slice(0, 500) : [raw]) {
    const p = Ev.safeParse(item);
    if (!p.success) continue;
    const e = p.data, id = e["message-id"];
    await db().transaction(async (tx) => {
      const key = sha256(`${id}|${e.event}|${e.ts_event ?? e.date ?? ""}`);
      if (!(await tx.insert(webhookEvents).values({ key }).onConflictDoNothing().returning()).length) return; // duplicate delivery
      const [o] = await tx.select().from(outreach).where(eq(outreach.providerMsgId, id));
      if (!o) return;
      if (e.event === "delivered") await tx.update(outreach).set({ deliveredAt: new Date() }).where(and(eq(outreach.id, o.id), isNull(outreach.deliveredAt)));
      else if (["opened", "unique_opened"].includes(e.event)) {
        const first = await tx.update(outreach).set({ openedAt: new Date() }).where(and(eq(outreach.id, o.id), isNull(outreach.openedAt))).returning({ id: outreach.id });
        if (first.length) await logEvent(tx, o.applicationId, "email", "email_opened");
      } else if (BAD.has(e.event)) {
        await tx.update(outreach).set({ lastError: `Email ${e.event.replaceAll("_", " ")}` }).where(eq(outreach.id, o.id));
        await tx.update(applications).set({ lastError: `Email ${e.event.replaceAll("_", " ")}` }).where(eq(applications.id, o.applicationId));
        await logEvent(tx, o.applicationId, "email", e.event);
      }
    });
  }
  return Response.json({ ok: true });
}
