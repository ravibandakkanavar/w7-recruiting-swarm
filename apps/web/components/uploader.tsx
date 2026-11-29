"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input, Select } from "./ui";

export function Uploader({ jobs, initial }: { jobs: { id: string; title: string }[]; initial?: string }) {
  const [job, setJob] = useState(jobs.some((j) => j.id === initial) ? initial! : jobs[0].id);
  const [files, setFiles] = useState<File[]>([]), [log, setLog] = useState<{ name: string; ok: boolean; msg: string }[]>([]), [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setLog([]);
    for (const f of files) { // one request per file keeps each under the host's body limit
      const d = new FormData(); d.set("file", f); d.set("job_id", job);
      let msg = "Upload failed", ok = false;
      try { const r = await fetch("/api/upload", { method: "POST", body: d }); const j = await r.json(); ok = r.ok; msg = j.message ?? msg; } catch { /* network */ }
      setLog((l) => [...l, { name: f.name, ok, msg }]);
    }
    setBusy(false); setFiles([]);
  }
  return (
    <div className="space-y-4">
      <Field label="Job"><Select value={job} onChange={(e) => setJob(e.target.value)}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</Select></Field>
      <Field label="Resumes"><Input type="file" accept="application/pdf" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} /></Field>
      <Button disabled={!files.length || busy} onClick={go}>{busy ? "Uploading…" : `Upload${files.length ? ` ${files.length}` : ""}`}</Button>
      {log.length > 0 && <ul className="space-y-1 text-sm" role="status">{log.map((l, i) => <li key={i} className={l.ok ? "" : "text-bad"}>{l.name}: {l.msg}</li>)}</ul>}
      {log.some((l) => l.ok) && <Link className="text-sm font-medium text-brand underline" href={`/jobs/${job}/pipeline`}>Open the pipeline</Link>}
    </div>
  );
}
