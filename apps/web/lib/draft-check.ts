/** Deterministic checks on a generated email. These flag; the recruiter decides. */
export const LINK = "{{booking_link}}";
export const MAX_WORDS = 150;

export function normaliseDraft(body: string): string {
  let b = body.replace(/\r\n/g, "\n").trim();
  if (!b.includes(LINK)) b += `\n\nPick a time that suits you: ${LINK}`;
  return b;
}
export function checkDraft(body: string, facts: string): string[] {
  const w: string[] = [], prose = body.replaceAll(LINK, "");
  const words = prose.split(/\s+/).filter(Boolean).length;
  if (words > MAX_WORDS) w.push(`Email is ${words} words (limit ${MAX_WORDS})`);
  if (/(https?:\/\/|www\.)\S+/i.test(prose)) w.push("Contains a link other than the booking link");
  const known = new Set(facts.match(/\d+(?:\.\d+)?/g) ?? []);
  const unknown = [...new Set(prose.match(/\d+(?:\.\d+)?/g) ?? [])].filter((n) => !known.has(n));
  if (unknown.length) w.push(`Number not found in the resume or job: ${unknown.join(", ")}`);
  if (/\[[^\]]{2,40}\]|\{\{(?!booking_link)/.test(body)) w.push("Contains an unfilled placeholder");
  return w;
}

type Exp = { title: string | null; company: string | null; summary: string };
const has = (text: string, term: string) => new RegExp(`(?<![\\w+#])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w+#])`, "i").test(text);
/** Skills tied to an employer (same sentence, or "where you ...") that no matching experience entry supports. */
export function unsupportedPairings(body: string, skills: string[], experience: Exp[]): string[] {
  const out = new Set<string>();
  for (const s of body.replaceAll(LINK, "").split(/(?<=[.!?])\s+|\n+/)) {
    const at = experience.filter((e) => e.company && has(s, e.company));
    const entries = at.length ? at : /\bwhere you\b/i.test(s) ? experience : [];
    if (!entries.length) continue;
    for (const k of skills) if (has(s, k) && !entries.some((e) => has(e.summary, k))) out.add(`${k} (${at.map((e) => e.company).join(", ") || "a past role"})`);
  }
  return [...out];
}
export const pairingWarning = (p: string[]) => `The resume does not say these skills were used there: ${p.join("; ")}`;
