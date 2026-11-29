import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray } from "drizzle-orm";
import { requireRecruiter } from "@/lib/auth";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/job";
import { latestInterview } from "@/lib/queries";
import { applications, candidates, eventsLog, jobs, outreach } from "@/lib/schema";
import { STAGE_LABEL } from "@/lib/stages";
import { cancelInterview, deleteCandidate, openDraft, saveCandidate, setOutcome } from "@/app/actions";
import { ActionButton, ActionForm, LiveRefresh, LocalTime } from "@/components/client";
import { Alert, Badge, buttonClass, Card, Field, Fit, Input, Textarea, Title } from "@/components/ui";

const PART: Record<string, string> = { similarity: "Similarity to the job", skills: "Must-have skills", experience: "Experience" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRecruiter(), { id } = await params;
  if (!isUuid(id)) notFound();
  const [c] = await db().select().from(candidates).where(and(eq(candidates.id, id), eq(candidates.orgId, me.orgId)));
  if (!c) notFound();
  const apps = await db().select({ a: applications, title: jobs.title }).from(applications).innerJoin(jobs, eq(jobs.id, applications.jobId)).where(and(eq(applications.candidateId, id), eq(applications.orgId, me.orgId)));
  const ids = apps.map((x) => x.a.id);
  const events = ids.length ? await db().select().from(eventsLog).where(inArray(eventsLog.applicationId, ids)).orderBy(desc(eventsLog.id)).limit(60) : [];
  const details = await Promise.all(apps.map(async (x) => ({
    ...x, iv: await latestInterview(x.a.id),
    mails: await db().select().from(outreach).where(eq(outreach.applicationId, x.a.id)).orderBy(desc(outreach.createdAt)),
  })));
  return (
    <>
      <LiveRefresh seconds={8} />
      <Title sub={[c.email, c.phone, c.location].filter(Boolean).join(" · ") || "Contact details not found yet"} actions={<>
        {c.resumePath && <a className={buttonClass({ variant: "outline" })} href={`/api/resume/${c.id}`} target="_blank" rel="noreferrer">Open resume</a>}
        <ActionButton variant="danger" confirm="Permanently delete this candidate, their resume and all their history?" action={deleteCandidate.bind(null, c.id)} redirectTo="/jobs">Delete candidate</ActionButton></>}>{c.name ?? "Unnamed candidate"}</Title>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          {details.map(({ a, title, iv, mails }) => {
            const mail = mails.find((m) => m.status !== "discarded");
            return (
              <Card key={a.id}>
                <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold"><Link className="hover:underline" href={`/jobs/${a.jobId}/pipeline`}>{title}</Link></h2><Badge>{STAGE_LABEL[a.stage]}</Badge><Fit score={a.fitScore} /></div>
                {a.lastError && <div className="mt-3"><Alert>{a.lastError}</Alert></div>}
                {a.scoreBreakdown && (
                  <div className="mt-4 space-y-2">
                    {Object.entries(a.scoreBreakdown.parts).map(([k, v]) => (
                      <div key={k} className="grid grid-cols-[11rem_1fr_9rem] items-center gap-3 text-sm">
                        <span>{PART[k] ?? k}</span><span className="h-2 overflow-hidden rounded bg-line"><span className="block h-full bg-brand" style={{ width: `${v * 100}%` }} /></span>
                        <span className="text-right tabular-nums text-muted">{Math.round(v * 100)}% × {a.scoreBreakdown!.weights[k].toFixed(2)}</span>
                      </div>))}
                    <p className="text-sm text-muted">{a.scoreBreakdown.matched.length > 0 && <>Has {a.scoreBreakdown.matched.join(", ")}. </>}{a.scoreBreakdown.missing.length > 0 && <>Not found: {a.scoreBreakdown.missing.join(", ")}.</>}</p>
                  </div>)}
                {iv?.status === "booked" && iv.startAt && <p className="mt-4 text-sm">Interview: <strong><LocalTime iso={iv.startAt.toISOString()} /></strong>{iv.meetUrl && <> · <a className="underline" href={iv.meetUrl}>Meet link</a></>}</p>}
                <div className="mt-4 flex flex-wrap items-start gap-2">
                  {a.stage === "scored" && <ActionButton action={openDraft.bind(null, a.id)}>Draft email</ActionButton>}
                  {mail && <Link className={buttonClass({ variant: "outline" })} href={`/outreach/${mail.id}`}>View email ({mail.status})</Link>}
                  {iv && ["booked", "attended", "no_show"].includes(iv.status) && iv.startAt && iv.startAt < new Date() && <>
                    <ActionButton variant="outline" action={setOutcome.bind(null, iv.id, "attended")}>{iv.status === "attended" ? "✓ Attended" : "Attended"}</ActionButton>
                    <ActionButton variant="outline" action={setOutcome.bind(null, iv.id, "no_show")}>{iv.status === "no_show" ? "✓ No-show" : "No-show"}</ActionButton></>}
                  {iv?.status === "booked" && iv.startAt && iv.startAt > new Date() && <ActionButton variant="danger" confirm="Cancel the interview, email the candidate a cancellation and reject the application?" action={cancelInterview.bind(null, iv.id)}>Cancel interview and reject</ActionButton>}
                </div>
              </Card>);
          })}
          <Card>
            <h2 className="mb-3 font-semibold">Experience and education</h2>
            <ul className="space-y-3 text-sm">{c.experience.map((e, i) => <li key={i}><strong>{e.title ?? "Role"}</strong>{e.company && `, ${e.company}`} <span className="text-muted">{e.start} to {e.end ?? "present"}</span><p className="text-muted">{e.summary}</p></li>)}
              {c.education.map((e, i) => <li key={`e${i}`}><strong>{e.degree ?? "Study"}</strong>{e.university && `, ${e.university}`} <span className="text-muted">{e.year}</span></li>)}</ul>
            {!c.experience.length && <p className="text-sm text-muted">Nothing extracted yet.</p>}
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <h2 className="font-semibold">Parsed profile</h2>
            <p className="mb-4 text-sm text-muted">Correct anything the parser got wrong. Saving rescores the candidate.{c.parseConfidence !== null && c.parseConfidence < 0.8 && " Some fields were not found, so please check this one."}</p>
            <ActionForm action={saveCandidate.bind(null, c.id)} submit="Save profile">
              <div key={c.updatedAt.toISOString()} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name"><Input name="name" defaultValue={c.name ?? ""} /></Field><Field label="Email"><Input name="email" type="email" defaultValue={c.email ?? ""} /></Field>
                <Field label="Phone"><Input name="phone" defaultValue={c.phone ?? ""} /></Field><Field label="Location"><Input name="location" defaultValue={c.location ?? ""} /></Field>
              </div>
              <Field label="Skills" hint="Separate with commas"><Textarea name="skills" rows={3} defaultValue={c.skills.join(", ")} /></Field>
              <Field label="Years of experience"><Input name="years_exp" type="number" step={0.1} min={0} max={60} defaultValue={c.yearsExp} /></Field>
              </div>
            </ActionForm>
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">Timeline</h2>
            <ol className="space-y-2 text-sm">{events.map((e) => <li key={e.id} className="flex justify-between gap-3"><span>{e.type.replaceAll("_", " ")} <span className="text-muted">by {e.actor.split(":")[0]}{apps.length > 1 && `, ${apps.find((x) => x.a.id === e.applicationId)?.title}`}</span></span><span className="shrink-0 text-muted"><LocalTime iso={e.createdAt.toISOString()} /></span></li>)}</ol>
          </Card>
        </div>
      </div>
    </>
  );
}
