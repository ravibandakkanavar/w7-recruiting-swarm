import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db } from "./db";
import { applications, candidates, interviews, jobs, outreach, recruiters } from "./schema";

/** Everything needed to act on one application, only if it belongs to the org. */
export async function appContext(orgId: string, applicationId: string) {
  return (await db().select({ app: applications, cand: candidates, job: jobs, owner: recruiters }).from(applications)
    .innerJoin(candidates, eq(candidates.id, applications.candidateId)).innerJoin(jobs, eq(jobs.id, applications.jobId)).innerJoin(recruiters, eq(recruiters.id, jobs.createdBy))
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId))).limit(1))[0];
}
export async function outreachContext(orgId: string, outreachId: string) {
  const o = (await db().select({ o: outreach }).from(outreach).innerJoin(applications, eq(applications.id, outreach.applicationId))
    .where(and(eq(outreach.id, outreachId), eq(applications.orgId, orgId))).limit(1))[0]?.o;
  if (!o) return null;
  const ctx = await appContext(orgId, o.applicationId);
  return ctx ? { o, ...ctx } : null;
}
export const latestInterview = async (applicationId: string) =>
  (await db().select().from(interviews).where(eq(interviews.applicationId, applicationId)).orderBy(desc(interviews.updatedAt)).limit(1))[0];
