import { and, eq } from "drizzle-orm";
import { getRecruiter } from "@/lib/auth";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/job";
import { candidates } from "@/lib/schema";
import { getResume } from "@/lib/storage";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getRecruiter(), { id } = await params;
  if (!me) return new Response("Unauthorized", { status: 401 });
  const [c] = isUuid(id) ? await db().select({ p: candidates.resumePath }).from(candidates).where(and(eq(candidates.id, id), eq(candidates.orgId, me.orgId))) : [];
  if (!c?.p) return new Response("Not found", { status: 404 });
  const r = await getResume(c.p);
  if ("url" in r) return Response.redirect(r.url, 302);
  return new Response(new Uint8Array(r.bytes), { headers: { "content-type": "application/pdf", "content-disposition": "inline", "cache-control": "private, no-store", "content-security-policy": "sandbox" } });
}
