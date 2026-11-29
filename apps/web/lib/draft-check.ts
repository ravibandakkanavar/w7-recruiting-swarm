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
