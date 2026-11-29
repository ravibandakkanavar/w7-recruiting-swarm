import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { requireRecruiter } from "@/lib/auth";
import { db } from "@/lib/db";
import { applications, jobs } from "@/lib/schema";
import { buttonClass, Card, Title } from "@/components/ui";

export default async function Page() {
  const me = await requireRecruiter();
  const rows = await db().select({ id: jobs.id, title: jobs.title, must: jobs.mustHaveSkills, n: sql<number>`count(${applications.id})::int`, ready: sql<number>`(count(*) filter (where ${applications.stage}='draft_ready'))::int` })
    .from(jobs).leftJoin(applications, eq(applications.jobId, jobs.id)).where(eq(jobs.orgId, me.orgId)).groupBy(jobs.id).orderBy(desc(jobs.createdAt));
  return (
    <>
      <Title sub="Each job has its own pipeline." actions={<Link className={buttonClass()} href="/jobs/new">New job</Link>}>Jobs</Title>
      {rows.length === 0 && <Card><p className="text-sm text-muted">No jobs yet. Create one, then upload resumes against it.</p></Card>}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((j) => (
          <li key={j.id}><Link href={`/jobs/${j.id}/pipeline`} className="block h-full rounded-lg border border-line bg-card p-5 hover:border-brand">
            <h2 className="font-semibold">{j.title}</h2>
            <p className="mt-1 text-sm text-muted">{j.must.slice(0, 5).join(", ") || "No must-have skills set"}</p>
            <p className="mt-3 text-sm">{j.n} candidate{j.n === 1 ? "" : "s"}{j.ready > 0 && <span className="text-brand"> · {j.ready} email{j.ready === 1 ? "" : "s"} to review</span>}</p>
          </Link></li>
        ))}
      </ul>
    </>
  );
}
