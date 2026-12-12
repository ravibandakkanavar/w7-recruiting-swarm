import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRecruiter } from "@/lib/auth";
import { isUuid } from "@/lib/job";
import { outreachContext } from "@/lib/queries";
import { LINK } from "@/lib/draft-check";
import { calendarReady } from "@/lib/gcal";
import { emailMode } from "@/lib/env";
import { markReplied, moveStage, newBookingLink, regenerate, resolveUnknown, saveDraft, sendOutreach } from "@/app/actions";
import { ActionButton, ActionForm, CopyAction, LocalTime } from "@/components/client";
import { Alert, Badge, Card, Field, Fit, Input, Textarea, Title } from "@/components/ui";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRecruiter(), { id } = await params;
  const x = isUuid(id) ? await outreachContext(me.orgId, id) : null;
  if (!x) notFound();
  const { o, app, cand, job, owner } = x, draft = o.status === "draft", manual = emailMode() === "manual";
  return (
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <div>
        <Title sub={<>To {cand.email ?? "no email address yet"} for <Link className="underline" href={`/jobs/${job.id}/pipeline`}>{job.title}</Link></>} actions={<Badge tone={o.status === "sent" ? "good" : "neutral"}>{o.status}</Badge>}>Email to <Link className="hover:underline" href={`/candidates/${cand.id}`}>{cand.name ?? "candidate"}</Link></Title>
        <div className="space-y-4">
          {o.lastError && <Alert>{o.lastError}</Alert>}
          {draft && o.warnings.map((w) => <Alert key={w} tone="warn">Check this: {w}</Alert>)}
          {draft && !calendarReady(owner) && <Alert tone="warn">Connect Google Calendar in <Link className="underline" href="/settings">Settings</Link> before sending, so the booking link works.</Alert>}
          <Card>
            {draft ? (
              <ActionForm action={saveDraft.bind(null, o.id)} submit="Save changes">
                <div key={o.updatedAt.toISOString()} className="space-y-4">
                <Field label="Subject"><Input name="subject" defaultValue={o.subject} /></Field>
                <Field label="Message" hint={`${LINK} becomes the candidate's private booking link when you send`}><Textarea name="body" rows={14} defaultValue={o.body} /></Field>
                </div>
              </ActionForm>
            ) : <><p className="font-medium">{o.subject}</p><p className="mt-3 whitespace-pre-wrap text-sm">{o.body.replace(LINK, "[private booking link]")}</p></>}
          </Card>
          {manual && <CopyAction key="approve" show={draft} label="Approve and get the email" confirm="Approve the saved version? You will then copy it and send it yourself." action={sendOutreach.bind(null, o.id)} />}
          {manual && <CopyAction key="relink" show={["sent", "replied"].includes(o.status) && app.stage === "contacted"} label="Make a new booking link" confirm="Replace the booking link? The previous one stops working." action={newBookingLink.bind(null, o.id)} />}
          <div className="flex flex-wrap items-start gap-2">
            {draft && <>
              {!manual && <ActionButton confirm={`Send the saved version to ${cand.email}? Unsaved edits are not included.`} action={sendOutreach.bind(null, o.id)}>Approve and send</ActionButton>}
              <ActionButton variant="outline" confirm="Replace this draft with a new one?" action={regenerate.bind(null, o.id)}>Regenerate</ActionButton>
              <ActionButton variant="danger" action={moveStage.bind(null, app.id, "rejected")} redirectTo={`/jobs/${job.id}/pipeline`}>Reject candidate</ActionButton></>}
            {o.status === "approved" && o.lastError && <>
              <ActionButton variant="outline" action={resolveUnknown.bind(null, o.id, true)}>It was sent</ActionButton>
              <ActionButton variant="outline" action={resolveUnknown.bind(null, o.id, false)}>It was not sent</ActionButton></>}
            {o.status === "sent" && <ActionButton variant="outline" action={markReplied.bind(null, o.id)}>Mark as replied</ActionButton>}
          </div>
        </div>
      </div>
      <aside className="space-y-6">
        <Card><h2 className="mb-2 font-semibold">Why this candidate</h2><Fit score={app.fitScore} />
          <p className="mt-2 text-sm text-muted">{app.scoreBreakdown && <>Has {app.scoreBreakdown.matched.join(", ") || "none of the must-haves"}. {app.scoreBreakdown.missing.length > 0 && `Not found: ${app.scoreBreakdown.missing.join(", ")}.`}</>}</p></Card>
        <Card><h2 className="mb-2 font-semibold">Facts the draft used</h2><ul className="list-disc space-y-1 pl-5 text-sm">{o.personalisationPoints.map((p) => <li key={p}>{p}</li>)}</ul><p className="mt-3 text-xs text-muted">Written by {o.model}. Check each fact against the resume before sending.</p></Card>
        {o.sentAt && <Card><h2 className="mb-2 font-semibold">Delivery</h2><ul className="space-y-1 text-sm">{([["Sent", o.sentAt], ["Delivered", o.deliveredAt], ["Opened", o.openedAt], ["Replied", o.repliedAt]] as const).map(([l, d]) => <li key={l}>{l}: {d ? <LocalTime iso={d.toISOString()} /> : "not yet"}</li>)}</ul></Card>}
      </aside>
    </div>
  );
}
