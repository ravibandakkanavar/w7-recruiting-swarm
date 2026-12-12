import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { emailMode, need } from "./env";

export type Mail = { to: string; toName?: string | null; replyTo?: string; fromName: string; subject: string; text: string; idempotencyKey: string };
/** definite: the provider refused it, so it was not sent. Otherwise the outcome is unknown (timeout / 5xx). */
export class SendError extends Error { constructor(m: string, public definite: boolean) { super(m); } }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const toHtml = (t: string) =>
  `<div style="font:15px/1.6 system-ui,sans-serif;color:#222">${esc(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, "<br>")}</div>`;
export const localDir = (d: string) => path.resolve(process.env.LOCAL_DIR ?? path.join(process.cwd(), "../../.local"), d);

export async function sendMail(m: Mail): Promise<string> {
  if (emailMode() === "manual") throw new SendError("No email provider is configured", true);
  if (emailMode() === "fake") {
    const id = `fake-${m.idempotencyKey}`;
    await mkdir(localDir("outbox"), { recursive: true });
    await writeFile(path.join(localDir("outbox"), `${id}.json`), JSON.stringify(m, null, 1));
    return id;
  }
  let r: Response;
  try {
    r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", signal: AbortSignal.timeout(20_000),
      headers: { "api-key": need("BREVO_API_KEY"), "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: m.fromName, email: need("BREVO_SENDER_EMAIL") }, to: [{ email: m.to, ...(m.toName ? { name: m.toName } : {}) }],
        ...(m.replyTo ? { replyTo: { email: m.replyTo } } : {}), subject: m.subject, htmlContent: toHtml(m.text), textContent: m.text,
        headers: { idempotencyKey: m.idempotencyKey },
      }),
    });
  } catch { throw new SendError("Email provider did not respond", false); }
  if (!r.ok) throw new SendError(`Email provider returned ${r.status}`, r.status < 500);
  return String((await r.json()).messageId ?? "");
}
