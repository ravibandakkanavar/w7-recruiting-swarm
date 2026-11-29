import "server-only";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "./db";
import { jobs } from "./schema";
import { requireRecruiter } from "./auth";

export const isUuid = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
export async function jobOr404(id: string) {
  const me = await requireRecruiter();
  if (!isUuid(id)) notFound();
  const [job] = await db().select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.orgId, me.orgId)));
  if (!job) notFound();
  return { me, job };
}
