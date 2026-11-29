import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { applications, candidates } from "@/lib/schema";
import { jobOr404 } from "@/lib/job";
import { buttonClass, Title } from "@/components/ui";
import { LiveRefresh } from "@/components/client";
import { Board } from "@/components/board";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { job } = await jobOr404((await params).id);
  const cards = await db().select({
    id: applications.id, stage: applications.stage, fit: applications.fitScore, error: applications.lastError, matched: sql<string[] | null>`${applications.scoreBreakdown}->'matched'`,
    candidateId: candidates.id, name: candidates.name, skills: candidates.skills,
    outreachId: sql<string | null>`(select o.id from outreach o where o.application_id=${applications.id} and o.status<>'discarded' order by o.created_at desc limit 1)`,
  }).from(applications).innerJoin(candidates, eq(candidates.id, applications.candidateId)).where(eq(applications.jobId, job.id)).orderBy(desc(sql`coalesce(${applications.fitScore},0)`));
  return (
    <>
      <LiveRefresh />
      <Title sub={`Must have: ${job.mustHaveSkills.join(", ") || "not set"}. ${job.minYearsExp || 0}+ years.`} actions={<>
        <Link className={buttonClass({ variant: "outline" })} href={`/jobs/${job.id}/edit`}>Edit job</Link>
        <Link className={buttonClass({ variant: "outline" })} href={`/jobs/${job.id}/matches`}>Find matches</Link>
        <Link className={buttonClass()} href={`/candidates/upload?job=${job.id}`}>Upload resumes</Link></>}>{job.title}</Title>
      <Board cards={cards.map((c) => ({ ...c, skills: (c.matched?.length ? c.matched : c.skills).slice(0, 3) }))} />
    </>
  );
}
