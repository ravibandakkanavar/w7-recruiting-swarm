import { and, eq } from "drizzle-orm";
import { getRecruiter } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { db, enqueue, logEvent } from "@/lib/db";
import { isUuid } from "@/lib/job";
import { applications, candidates, jobs } from "@/lib/schema";
import { putResume } from "@/lib/storage";

const MAX = 4 * 1024 * 1024;
const no = (message: string, status = 400) => Response.json({ message }, { status });
export async function POST(req: Request) {
  const me = await getRecruiter();
  if (!me) return no("Sign in first", 401);
  if (Number(req.headers.get("content-length") ?? 0) > MAX + 10_000) return no("File is over 4 MB", 413);
  const f = await req.formData().catch(() => null), file = f?.get("file"), jobId = String(f?.get("job_id") ?? "");
  if (!(file instanceof File) || !isUuid(jobId)) return no("Choose a job and a PDF");
  if (file.size > MAX) return no("File is over 4 MB", 413);
  const buf = Buffer.from(await file.arrayBuffer());
  if (!buf.subarray(0, 1024).includes("%PDF-")) return no("This file is not a PDF", 415);
  const [job] = await db().select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.orgId, me.orgId)));
  if (!job) return no("Job not found", 404);

  const hash = sha256(buf), path = `${me.orgId}/${hash}.pdf`;
  try { await putResume(path, buf); } catch { return no("Could not store the file. Please try again.", 502); }
  const message = await db().transaction(async (tx) => {
    const [made] = await tx.insert(candidates).values({ orgId: me.orgId, resumePath: path, resumeSha256: hash }).onConflictDoNothing().returning({ id: candidates.id });
    const cand = made ?? (await tx.select({ id: candidates.id }).from(candidates).where(and(eq(candidates.orgId, me.orgId), eq(candidates.resumeSha256, hash))))[0];
    const [app] = await tx.insert(applications).values({ orgId: me.orgId, jobId, candidateId: cand.id }).onConflictDoNothing().returning({ id: applications.id });
    if (!app) return "Already in this pipeline";
    await logEvent(tx, app.id, `recruiter:${me.id}`, "uploaded");
    if (made) await enqueue(tx, me.orgId, "worker.parse_resume", { candidate_id: cand.id }, `parse:${cand.id}`);
    else {
      await tx.update(applications).set({ stage: "parsed" }).where(eq(applications.id, app.id));
      await enqueue(tx, me.orgId, "worker.embed_candidate", { candidate_id: cand.id }, `embed_candidate:${cand.id}`);
    }
    return made ? "Uploaded" : "Known candidate, added to this job";
  });
  return Response.json({ message });
}
