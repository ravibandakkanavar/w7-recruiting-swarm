import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { need, useFake } from "./env";
import { localDir } from "./email";

const fake = () => useFake("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
const bucket = () => process.env.RESUME_BUCKET ?? "resumes";
const headers = () => ({ authorization: `Bearer ${need("SUPABASE_SERVICE_ROLE_KEY")}`, apikey: need("SUPABASE_SERVICE_ROLE_KEY") });
const local = (p: string) => {
  const base = localDir("storage"), f = path.resolve(base, p);
  if (!f.startsWith(base + path.sep)) throw new Error("bad path");
  return f;
};
const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

export async function putResume(p: string, data: Buffer) {
  if (fake()) { await mkdir(path.dirname(local(p)), { recursive: true }); await writeFile(local(p), data); return; }
  const r = await fetch(`${need("SUPABASE_URL")}/storage/v1/object/${bucket()}/${enc(p)}`, {
    method: "POST", headers: { ...headers(), "content-type": "application/pdf", "x-upsert": "true" }, body: new Uint8Array(data),
  });
  if (!r.ok) throw new Error(`Storage upload failed (${r.status})`);
}
/** Local: bytes to proxy. Supabase: a signed URL valid for one minute. */
export async function getResume(p: string): Promise<{ bytes: Buffer } | { url: string }> {
  if (fake()) return { bytes: await readFile(local(p)) };
  const r = await fetch(`${need("SUPABASE_URL")}/storage/v1/object/sign/${bucket()}/${enc(p)}`, {
    method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }),
  });
  if (!r.ok) throw new Error(`Storage sign failed (${r.status})`);
  return { url: `${need("SUPABASE_URL")}/storage/v1${(await r.json()).signedURL}` };
}
export async function deleteResume(p: string) {
  if (fake()) { await rm(local(p), { force: true }); return; }
  const r = await fetch(`${need("SUPABASE_URL")}/storage/v1/object/${bucket()}`, {
    method: "DELETE", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ prefixes: [p] }),
  });
  if (!r.ok) throw new Error(`Storage delete failed (${r.status})`);
}
