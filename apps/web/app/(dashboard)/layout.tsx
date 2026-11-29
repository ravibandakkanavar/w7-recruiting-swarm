import Link from "next/link";
import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { requireRecruiter } from "@/lib/auth";
import { activeFakes, devAuth } from "@/lib/env";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRecruiter();
  const fakes = activeFakes();
  return (
    <>
      {fakes.length > 0 && <p className="bg-warn-soft px-6 py-1.5 text-center text-xs text-warn">Local demo. Stand-ins are active for: {fakes.join(", ")}. Nothing leaves this machine through them.</p>}
      <header className="border-b border-line bg-card">
        <nav className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3 text-sm">
          <Link href="/jobs" className="font-semibold text-brand">Recruiting Swarm</Link>
          <Link href="/jobs">Jobs</Link><Link href="/candidates/upload">Upload resumes</Link><Link href="/metrics">Show-up rate</Link><Link href="/settings">Settings</Link>
          <span className="ml-auto flex items-center gap-3">{devAuth() ? <span className="text-muted">{me.name} ({me.orgId})</span> : <><OrganizationSwitcher hidePersonal /><UserButton /></>}</span>
        </nav>
      </header>
      <main className="mx-auto max-w-[1800px] px-6 py-8">{children}</main>
    </>
  );
}
