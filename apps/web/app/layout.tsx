import "./globals.css";
import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { devAuth } from "@/lib/env";

export const metadata: Metadata = { title: "Recruiting Swarm", description: "From resume to booked interview, with a recruiter in control." };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{devAuth() ? children : <ClerkProvider>{children}</ClerkProvider>}</body></html>;
}
export const dynamic = "force-dynamic";
