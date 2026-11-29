import "server-only";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { recruiters, type Recruiter } from "./schema";
import { decrypt } from "./crypto";
import { appUrl, need, useFake } from "./env";
import type { Busy } from "./slots";

export const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.freebusy"];
export const calendarIsFake = () => useFake("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
export const calendarReady = (r: Recruiter) => calendarIsFake() || !!r.googleRefreshTokenEnc;
const redirect = () => `${appUrl()}/api/google/callback`;

export function consentUrl(state: string) {
  const q = new URLSearchParams({ client_id: need("GOOGLE_CLIENT_ID"), redirect_uri: redirect(), response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}
async function tokenCall(params: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ client_id: need("GOOGLE_CLIENT_ID"), client_secret: need("GOOGLE_CLIENT_SECRET"), ...params }),
  });
  return { ok: r.ok, j: await r.json().catch(() => ({})) };
}
export async function exchangeCode(code: string) {
  const { ok, j } = await tokenCall({ code, grant_type: "authorization_code", redirect_uri: redirect() });
  if (!ok || !j.refresh_token) throw new Error("Google did not return a refresh token");
  const claims = j.id_token ? JSON.parse(Buffer.from(String(j.id_token).split(".")[1], "base64url").toString()) : {};
  return { refreshToken: String(j.refresh_token), email: (claims.email as string) ?? null, scope: String(j.scope ?? "") };
}
export class CalendarDisconnected extends Error {}
async function access(r: Recruiter): Promise<string> {
  if (!r.googleRefreshTokenEnc) throw new CalendarDisconnected("Google Calendar is not connected");
  const { ok, j } = await tokenCall({ grant_type: "refresh_token", refresh_token: decrypt(r.googleRefreshTokenEnc) });
  if (!ok) {
    if (j.error === "invalid_grant") {
      await db().update(recruiters).set({ googleRefreshTokenEnc: null }).where(eq(recruiters.id, r.id));
      throw new CalendarDisconnected("Google Calendar access was revoked or expired");
    }
    throw new Error("Could not refresh Google access");
  }
  return j.access_token;
}
async function api(r: Recruiter, path: string, init: { method: string; body?: unknown }) {
  return fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    method: init.method, signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${await access(r)}`, "content-type": "application/json" }, body: init.body ? JSON.stringify(init.body) : undefined,
  });
}
export async function freeBusy(r: Recruiter, from: Date, to: Date): Promise<Busy[]> {
  if (calendarIsFake()) return [];
  const res = await api(r, "/freeBusy", { method: "POST", body: { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: "primary" }] } });
  if (!res.ok) throw new Error(`Google freeBusy returned ${res.status}`);
  const cal = (await res.json()).calendars?.primary;
  if (!cal || cal.errors?.length) throw new Error("Google freeBusy returned an error");
  return (cal.busy ?? []).map((b: { start: string; end: string }) => ({ start: new Date(b.start), end: new Date(b.end) }));
}
/** The event id derives from the interview id, so a retry cannot create a second event. */
export const eventIdFor = (interviewId: string, startAt: Date) => `rs${interviewId.replace(/-/g, "")}${Math.floor(+startAt / 60000).toString(32)}`;
export async function insertEvent(r: Recruiter, e: { eventId: string; summary: string; description: string; start: Date; end: Date; attendee: string }): Promise<{ meetUrl: string | null }> {
  if (calendarIsFake()) return { meetUrl: null };
  const res = await api(r, "/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all", {
    method: "POST",
    body: {
      id: e.eventId, summary: e.summary, description: e.description, start: { dateTime: e.start.toISOString() }, end: { dateTime: e.end.toISOString() },
      attendees: [{ email: e.attendee }], conferenceData: { createRequest: { requestId: e.eventId, conferenceSolutionKey: { type: "hangoutsMeet" } } },
    },
  });
  if (res.status === 409) { // already created by an earlier attempt
    const got = await api(r, `/calendars/primary/events/${e.eventId}`, { method: "GET" });
    const j = got.ok ? await got.json() : null;
    if (!j || j.status === "cancelled") throw new Error("Calendar event conflict");
    return { meetUrl: j.hangoutLink ?? null };
  }
  if (!res.ok) throw new Error(`Google events.insert returned ${res.status}`);
  return { meetUrl: (await res.json()).hangoutLink ?? null };
}
export async function deleteEvent(r: Recruiter, eventId: string) {
  if (calendarIsFake()) return;
  const res = await api(r, `/calendars/primary/events/${eventId}?sendUpdates=all`, { method: "DELETE" });
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Google events.delete returned ${res.status}`);
}
