import { cookies } from "next/headers";
import { getRecruiter } from "@/lib/auth";
import { newToken, signState } from "@/lib/crypto";
import { consentUrl } from "@/lib/gcal";
import { appUrl } from "@/lib/env";
export async function GET() {
  const me = await getRecruiter();
  if (!me) return Response.redirect(`${appUrl()}/sign-in`);
  const nonce = newToken();
  (await cookies()).set("g_nonce", nonce, { httpOnly: true, secure: appUrl().startsWith("https"), sameSite: "lax", maxAge: 600, path: "/api/google" });
  return Response.redirect(consentUrl(signState(JSON.stringify({ r: me.id, n: nonce, x: Date.now() + 600_000 }))));
}
