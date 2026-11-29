import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { jobOr404 } from "@/lib/job";
import { addToJob } from "@/app/actions";
import { ActionButton, LiveRefresh } from "@/components/client";
import { Badge, Card, Title } from "@/components/ui";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { me, job } = await jobOr404((await params).id);
  const rows = job.embedding ? ((await db().execute(sql`
    SELECT c.id, c.name, c.skills, c.years_exp, 1-(c.embedding <=> j.embedding) AS sim FROM candidates c, jobs j
    WHERE j.id=${job.id} AND c.org_id=${me.orgId} AND c.embedding IS NOT NULL AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_id=j.id AND a.candidate_id=c.id)
    ORDER BY c.embedding <=> j.embedding LIMIT 50`)) as unknown as { id: string; name: string; skills: string[]; years_exp: string; sim: number }[]) : [];
  return (
    <>
      {!job.embedding && <LiveRefresh />}
      <Title sub={<>Candidates from your other jobs, ranked by similarity to <Link className="underline" href={`/jobs/${job.id}/pipeline`}>{job.title}</Link>.</>}>Matches</Title>
      <Card>
        {!job.embedding ? <p className="text-sm text-muted">The scorer is still reading this job. Is the worker running?</p> : rows.length === 0 ? <p className="text-sm text-muted">No other candidates to suggest yet.</p> : null}
        <ul className="divide-y divide-line">{rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
            <Link href={`/candidates/${r.id}`} className="w-48 font-medium hover:underline">{r.name ?? "Unnamed"}</Link><Badge>{Math.round(Number(r.sim) * 100)}% similar</Badge>
            <span className="flex-1 text-muted">{r.skills.slice(0, 6).join(", ")} · {Number(r.years_exp)} years</span>
            <ActionButton variant="outline" action={addToJob.bind(null, job.id, r.id)}>Add to pipeline</ActionButton>
          </li>))}</ul>
      </Card>
    </>
  );
}
