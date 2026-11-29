import { requireRecruiter } from "@/lib/auth";
import { calendarIsFake } from "@/lib/gcal";
import { disconnectGoogle, saveSettings } from "@/app/actions";
import { ActionButton, ActionForm } from "@/components/client";
import { Alert, buttonClass, Card, Field, Input, Title } from "@/components/ui";

const MSG: Record<string, [("good" | "bad"), string]> = { connected: ["good", "Google Calendar connected."], denied: ["bad", "Google access was not granted."], failed: ["bad", "Could not connect Google Calendar. Please try again."] };
export default async function Page({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const me = await requireRecruiter(), m = MSG[(await searchParams).google ?? ""];
  let fake = false, configured = true;
  try { fake = calendarIsFake(); } catch { configured = false; }
  return (
    <div className="max-w-2xl space-y-6">
      <Title>Settings</Title>
      {m && <Alert tone={m[0]}>{m[1]}</Alert>}
      <Card>
        <h2 className="mb-2 font-semibold">Google Calendar</h2>
        {!configured ? <p className="text-sm text-muted">Google sign-in has not been configured for this deployment.</p>
          : fake ? <p className="text-sm text-muted">Using a local stand-in calendar with no busy times.</p>
          : me.googleRefreshTokenEnc ? <div className="flex items-center justify-between gap-3 text-sm"><span>Connected{me.googleEmail && ` as ${me.googleEmail}`}</span><ActionButton variant="danger" confirm="Disconnect? Booking links will stop working." action={disconnectGoogle}>Disconnect</ActionButton></div>
          : <a className={buttonClass()} href="/api/google/connect">Connect Google Calendar</a>}
      </Card>
      <Card>
        <ActionForm action={saveSettings} submit="Save settings">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name"><Input name="name" required defaultValue={me.name} /></Field>
            <Field label="Reply-to email" hint="Candidates' replies go here"><Input name="email" type="email" required defaultValue={me.email} /></Field>
            <Field label="Company name"><Input name="company_name" defaultValue={me.companyName} /></Field>
            <Field label="Email tone"><Input name="company_tone" defaultValue={me.companyTone} /></Field>
            <Field label="Timezone" hint="For example Asia/Kolkata"><Input name="timezone" defaultValue={me.timezone} /></Field>
            <Field label="Interview length (minutes)"><Input name="minutes" type="number" min={15} max={180} step={15} defaultValue={me.interviewMinutes} /></Field>
            <Field label="Day starts at (hour)"><Input name="work_start" type="number" min={0} max={23} defaultValue={me.workStartHour} /></Field>
            <Field label="Day ends at (hour)"><Input name="work_end" type="number" min={1} max={24} defaultValue={me.workEndHour} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reminders" defaultChecked={me.remindersEnabled} /> Send reminders 24 hours and 1 hour before new interviews</label>
        </ActionForm>
      </Card>
    </div>
  );
}
