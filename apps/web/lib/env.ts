/** Fakes stand in for external services in local development. They must be requested explicitly and never run on Vercel. */
export const fakesAllowed = () => process.env.ALLOW_FAKES === "1" && !process.env.VERCEL && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(appUrl());
export const devAuth = () => process.env.AUTH_MODE === "dev" && fakesAllowed();
export function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not configured`);
  return v;
}
/** configured → real; not configured + fakes allowed → fake; otherwise a clear error. */
export function useFake(...names: string[]): boolean {
  if (names.every((n) => process.env[n])) return false;
  if (fakesAllowed()) return true;
  throw new Error(`Not configured: ${names.filter((n) => !process.env[n]).join(", ")}`);
}
/** manual: no email provider, so the recruiter copies the approved email and sends it themselves. */
export function emailMode(): "brevo" | "fake" | "manual" {
  if (process.env.EMAIL_MODE === "manual") return "manual";
  if (process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL) return "brevo";
  return fakesAllowed() ? "fake" : "manual";
}
export function activeFakes(): string[] {
  if (!fakesAllowed()) return [];
  const out: string[] = [];
  if (devAuth()) out.push("sign-in");
  if (!process.env.SUPABASE_URL) out.push("file storage (local disk)");
  if (llmProvider() === "fake") out.push("AI drafts");
  if (emailMode() === "fake") out.push("email");
  if (!process.env.GOOGLE_CLIENT_ID) out.push("Google Calendar");
  return out;
}
export function llmProvider(): "groq" | "anthropic" | "fake" {
  const p = process.env.LLM_PROVIDER ?? "groq";
  if (p === "anthropic") return useFake("ANTHROPIC_API_KEY") ? "fake" : "anthropic";
  if (p === "fake") { if (!fakesAllowed()) throw new Error("LLM_PROVIDER=fake is not allowed here"); return "fake"; }
  return useFake("GROQ_API_KEY") ? "fake" : "groq";
}
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
