import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { devAuth } from "./lib/env";

// Public routes do their own checks: booking token, webhook secret, worker secret.
const isPublic = createRouteMatcher(["/", "/sign-in(.*)", "/sign-up(.*)", "/book/(.*)", "/api/book/(.*)", "/api/webhooks/(.*)", "/api/internal/(.*)"]);
const clerk = clerkMiddleware(async (auth, req) => { if (!isPublic(req)) await auth.protect(); });

export default function proxy(req: NextRequest, ev: NextFetchEvent) {
  return devAuth() ? NextResponse.next() : clerk(req, ev);
}
export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)", "/(api|trpc)(.*)"],
};
