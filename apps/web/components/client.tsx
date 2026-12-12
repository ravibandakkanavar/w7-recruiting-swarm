"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Alert, Button } from "./ui";

export type Result = { ok: boolean; message?: string; copy?: string };

/** Re-fetch server data while the tab is visible, so cards move as agents finish. */
export function LiveRefresh({ seconds = 4 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
export function ActionButton({ action, children, confirm, variant, redirectTo }: { action: () => Promise<Result>; children: ReactNode; confirm?: string; variant?: "primary" | "outline" | "danger" | "ghost"; redirectTo?: string }) {
  const [pending, start] = useTransition(), [res, setRes] = useState<Result | null>(null), router = useRouter();
  return (
    <span className="inline-flex flex-col gap-1">
      <Button type="button" variant={variant} disabled={pending} onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => { const r = await action(); setRes(r); if (r.ok && redirectTo) router.push(redirectTo); else router.refresh(); });
      }}>{pending ? "Working…" : children}</Button>
      {res?.message && <Alert tone={res.ok ? "good" : "bad"}>{res.message}</Alert>}
    </span>
  );
}
/** Stays mounted while the page around it changes, so text shown only once is not lost on refresh. */
export function CopyAction({ action, label, confirm, show }: { action: () => Promise<Result>; label: string; confirm: string; show: boolean }) {
  const [pending, start] = useTransition(), [res, setRes] = useState<Result | null>(null), [copied, setCopied] = useState(false), router = useRouter();
  if (!show && !res) return null;
  return (
    <div className="w-full space-y-2">
      {show && <Button type="button" variant={res ? "outline" : "primary"} disabled={pending} onClick={() => { if (window.confirm(confirm)) start(async () => { setCopied(false); setRes(await action()); router.refresh(); }); }}>{pending ? "Working…" : label}</Button>}
      {res?.message && <Alert tone={res.ok ? "good" : "bad"}>{res.message}</Alert>}
      {res?.copy && <><textarea aria-label="Text to copy" readOnly rows={res.copy.includes("\n") ? 12 : 2} value={res.copy} className="w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />
        <Button type="button" onClick={async () => { await navigator.clipboard.writeText(res.copy!); setCopied(true); }}>{copied ? "Copied" : "Copy"}</Button><p className="text-xs text-muted">The booking link is private and shown only now.</p></>}
    </div>
  );
}
export function ActionForm({ action, children, submit, className }: { action: (f: FormData) => Promise<Result>; children: ReactNode; submit: string; className?: string }) {
  const [pending, start] = useTransition(), [res, setRes] = useState<Result | null>(null), router = useRouter();
  return (
    <form className={className ?? "space-y-4"} onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget); // onSubmit, not action=, so React does not clear the fields on error
      start(async () => { const r = await action(f); setRes(r ?? null); router.refresh(); });
    }}>
      {children}
      {res?.message && <Alert tone={res.ok ? "good" : "bad"}>{res.message}</Alert>}
      <Button disabled={pending}>{pending ? "Saving…" : submit}</Button>
    </form>
  );
}
export function LocalTime({ iso }: { iso: string }) {
  const [t, set] = useState(iso.slice(0, 16).replace("T", " ") + " UTC");
  useEffect(() => set(new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })), [iso]);
  return <time dateTime={iso}>{t}</time>;
}
