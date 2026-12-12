import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { devAuth } from "./lib/env";

// Public routes do their own checks: booking token, webhook secret, worker secret.
const isPublic = createRouteMatcher(["/", "/sign-in(.*)", "/sign-up(.*)", "/book/(.*)", "/api/book/(.*)", "/api/webhooks/(.*)", "/api/internal/(.*)"]);
const isDataApi = createRouteMatcher(["/api/upload", "/api/resume/(.*)"]);
const clerk = clerkMiddleware(async (auth, req) => {
  if (isPublic(req)) return;
  // fetch() callers need a status they can act on, not a redirect to the sign-in page
  if (isDataApi(req) && !(await auth()).userId) return NextResponse.json({ message: "Your session has ended. Sign in again." }, { status: 401 });
  await auth.protect();
});

export default function proxy(req: NextRequest, ev: NextFetchEvent) {
  return devAuth() ? NextResponse.next() : clerk(req, ev);
}
export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)", "/(api|trpc)(.*)"],
};
