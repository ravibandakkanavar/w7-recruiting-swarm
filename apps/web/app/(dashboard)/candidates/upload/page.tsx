import { desc, eq } from "drizzle-orm";
import { requireRecruiter } from "@/lib/auth";
import { db } from "@/lib/db";
import { jobs } from "@/lib/schema";
import { Uploader } from "@/components/uploader";
import { Card, Title } from "@/components/ui";

export default async function Page({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const me = await requireRecruiter();
  const rows = await db().select({ id: jobs.id, title: jobs.title }).from(jobs).where(eq(jobs.orgId, me.orgId)).orderBy(desc(jobs.createdAt));
  return <div className="max-w-2xl"><Title sub="PDF only, up to 4 MB each.">Upload resumes</Title><Card>{rows.length ? <Uploader jobs={rows} initial={(await searchParams).job} /> : <p className="text-sm text-muted">Create a job first.</p>}</Card></div>;
}
