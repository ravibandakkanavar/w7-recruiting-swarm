import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { need } from "./env";

function key() {
  const k = Buffer.from(need("TOKEN_ENCRYPTION_KEY"), "base64");
  if (k.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
  return k;
}
export function encrypt(plain: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}
export function decrypt(blob: string): string {
  const [v, iv, tag, body] = blob.split(".");
  if (v !== "v1") throw new Error("Unknown ciphertext version");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
}
export const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export function safeEqual(a: string, b: string) {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}
export function bearerOk(header: string | null, secret: string | undefined) {
  return !!secret && !!header?.startsWith("Bearer ") && safeEqual(header.slice(7), secret);
}
export function signState(data: string) {
  const b = Buffer.from(data).toString("base64url");
  return `${b}.${createHmac("sha256", key()).update(`state:${b}`).digest("base64url")}`;
}
export function verifyState(s: string): string | null {
  const [b, sig] = s.split(".");
  if (!b || !sig) return null;
  return safeEqual(sig, createHmac("sha256", key()).update(`state:${b}`).digest("base64url")) ? Buffer.from(b, "base64url").toString() : null;
}
