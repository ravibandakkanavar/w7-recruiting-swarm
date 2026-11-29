import "server-only";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "./db";
import { devAuth } from "./env";
import { recruiters, type Recruiter } from "./schema";

async function identity(): Promise<{ userId: string; orgId: string | null } | null> {
  if (devAuth()) return { userId: "dev_user", orgId: (await cookies()).get("dev_org")?.value ?? "dev_org" };
  const a = await auth();
  return a.userId ? { userId: a.userId, orgId: a.orgId ?? null } : null;
}
async function find(userId: string, orgId: string) {
  return (await db().select().from(recruiters).where(and(eq(recruiters.clerkUserId, userId), eq(recruiters.orgId, orgId))).limit(1))[0];
}
/** Null when signed out or no organisation is active. The org id always comes from the session, never from input. */
export async function getRecruiter(): Promise<Recruiter | null> {
  const id = await identity();
  if (!id?.orgId) return null;
  const hit = await find(id.userId, id.orgId);
  if (hit) return hit;
  const u = devAuth() ? null : await currentUser();
  await db().insert(recruiters).values({
    clerkUserId: id.userId, orgId: id.orgId, name: u ? [u.firstName, u.lastName].filter(Boolean).join(" ") : "Dev Recruiter",
    email: u?.primaryEmailAddress?.emailAddress ?? "recruiter@example.com",
  }).onConflictDoNothing();
  return (await find(id.userId, id.orgId)) ?? null;
}
export async function requireRecruiter(): Promise<Recruiter> {
  const id = await identity();
  if (!id) redirect("/sign-in");
  if (!id.orgId) redirect("/choose-org");
  return (await getRecruiter())!;
}
