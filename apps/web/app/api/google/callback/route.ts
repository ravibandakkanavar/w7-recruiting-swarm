import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getRecruiter } from "@/lib/auth";
import { encrypt, safeEqual, verifyState } from "@/lib/crypto";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { exchangeCode } from "@/lib/gcal";
import { recruiters } from "@/lib/schema";
export async function GET(req: Request) {
  const back = (m: string) => Response.redirect(`${appUrl()}/settings?google=${m}`);
  const q = new URL(req.url).searchParams, me = await getRecruiter(), jar = await cookies();
  const nonce = jar.get("g_nonce")?.value;
  jar.delete({ name: "g_nonce", path: "/api/google" });
  if (q.get("error")) return back("denied");
  const st = verifyState(q.get("state") ?? ""), code = q.get("code");
  if (!me || !st || !code || !nonce) return back("failed");
  const s = JSON.parse(st) as { r: string; n: string; x: number };
  if (s.r !== me.id || s.x < Date.now() || !safeEqual(s.n, nonce)) return back("failed");
  try {
    const t = await exchangeCode(code);
    // Google lets people untick individual permissions
    if (!t.scope.includes("calendar.events") || !t.scope.includes("calendar.freebusy")) return back("denied");
    await db().update(recruiters).set({ googleRefreshTokenEnc: encrypt(t.refreshToken), googleEmail: t.email }).where(eq(recruiters.id, me.id));
    return back("connected");
  } catch { return back("failed"); }
}
