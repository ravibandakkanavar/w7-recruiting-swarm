/** LLM-as-judge for outreach. Needs GROQ_API_KEY (or LLM_PROVIDER=anthropic). Synthetic resumes only.
 *  Run: npx tsx --conditions=react-server --env-file=../../.env evals.mts
 *  The judge is the same model family as the writer, so also spot-check by hand. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { complete, draftEmail, facts, reviewDraft, RateLimited, type DraftInput } from "./lib/llm";
import { normaliseDraft } from "./lib/draft-check";

const dir = path.resolve("../../fixtures/resumes/holdout");
const schema = { type: "object", additionalProperties: false, required: ["personalisation", "accuracy", "tone", "invented_facts"], properties: { personalisation: { type: "integer" }, accuracy: { type: "integer" }, tone: { type: "integer" }, invented_facts: { type: "array", items: { type: "string" } } } };
const out = [];
async function patient<T>(fn: () => Promise<T>): Promise<T> {
  for (;;) try { return await fn(); } catch (e) { if (!(e instanceof RateLimited) || e.seconds > 300) throw e; await new Promise((r) => setTimeout(r, e.seconds * 1000 + 500)); }
}
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).slice(0, 10)) {
  const g = JSON.parse(readFileSync(path.join(dir, f), "utf8"));
  const i: DraftInput = { firstName: g.name.split(" ")[0], skills: g.skills, yearsExp: g.years_exp, experience: g.titles.map((t: string, n: number) => ({ title: t, company: g.companies[n], summary: "" })), jobTitle: g.titles[0], jobDescription: "Join a product team building software used by thousands of businesses.", mustHave: g.skills.slice(0, 3), recruiterName: "Sam", companyName: "Example Co", tone: "warm and professional" };
  const d = await patient(() => draftEmail(i));
  if (d.model.startsWith("fake")) throw new Error("Set a real LLM key first; judging the template would be meaningless");
  const body = normaliseDraft(d.body);
  const j = await patient(() => complete("Score the email 1-5 for personalisation, accuracy (every claim is supported by the facts) and tone. List any invented facts. Reply in JSON.", `${facts(i)}\n<email>${body}</email>`, schema));
  out.push({ file: f, warnings: reviewDraft(body, i), ...JSON.parse(j.text), subject: d.subject, body });
}
const mean = (k: string) => out.reduce((s, o) => s + o[k], 0) / out.length;
const summary = { n: out.length, personalisation: mean("personalisation"), accuracy: mean("accuracy"), tone: mean("tone"), with_invented_facts: out.filter((o) => o.invented_facts.length).length, with_warnings: out.filter((o) => o.warnings.length).length };
console.log(summary);
writeFileSync("outreach-eval.json", JSON.stringify({ summary, out }, null, 1));
