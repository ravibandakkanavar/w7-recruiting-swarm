"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, Button } from "./ui";

export function Picker({ token, slots, booked, meetUrl }: { token: string; slots: string[]; booked: string | null; meetUrl: string | null }) {
  const router = useRouter(), [tz, setTz] = useState<string | null>(null), [pick, setPick] = useState<string | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  if (!tz) return <p className="mt-6 text-sm text-muted">Loading times…</p>; // times only make sense in the visitor's zone
  const fmt = (s: string) => new Date(s).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  if (booked) return <div className="mt-6 space-y-2"><Alert tone="good">You are booked.</Alert><p className="font-medium">{fmt(booked)}</p><p className="text-sm text-muted">{tz}. A calendar invite is on its way.</p>{meetUrl && <a className="text-sm underline" href={meetUrl}>Join link</a>}</div>;
  async function go() {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/book/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ start: pick, tz }) });
      const j = await r.json();
      if (!r.ok) { setErr(j.message); setPick(null); }
      router.refresh();
    } catch { setErr("Could not reach the server. Please try again."); }
    setBusy(false);
  }
  if (!slots.length) return <div className="mt-6 space-y-3">{err && <Alert>{err}</Alert>}<p className="text-sm">There are no open times in the next few days. Please reply to the email.</p></div>;
  return (
    <div className="mt-6 space-y-3">
      <p className="text-sm text-muted">Times shown in {tz}</p>
      <ul className="space-y-2">{slots.map((s) => <li key={s}><button data-testid="slot" aria-pressed={pick === s} onClick={() => setPick(s)} className={`w-full rounded-md border px-4 py-3 text-left text-sm ${pick === s ? "border-brand bg-brand-soft font-medium" : "border-line hover:border-brand"}`}>{fmt(s)}</button></li>)}</ul>
      {err && <Alert>{err}</Alert>}
      <Button disabled={!pick || busy} onClick={go} className="w-full">{busy ? "Booking…" : "Confirm this time"}</Button>
    </div>
  );
}
