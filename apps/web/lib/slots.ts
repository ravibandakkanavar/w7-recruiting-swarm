import { DateTime } from "luxon";

export type Busy = { start: Date; end: Date };
export type SlotConfig = { timezone: string; workStartHour: number; workEndHour: number; interviewMinutes: number };
export const LEAD_HOURS = 12, DAYS_AHEAD = 10, MAX_SLOTS = 5;
const STEP = 30;

/** Every open slot within working hours, weekdays only, in the recruiter's timezone. */
export function openSlots(cfg: SlotConfig, busy: Busy[], now: Date): Date[] {
  const out: Date[] = [], earliest = now.getTime() + LEAD_HOURS * 3600_000;
  const today = DateTime.fromJSDate(now, { zone: cfg.timezone }).startOf("day");
  for (let d = 0; d <= DAYS_AHEAD; d++) {
    const day = today.plus({ days: d });
    if (day.weekday > 5) continue;
    const close = day.plus({ days: cfg.workEndHour === 24 ? 1 : 0 }).set({ hour: cfg.workEndHour % 24 }).toMillis();
    for (let t = day.set({ hour: cfg.workStartHour }); ; t = t.plus({ minutes: STEP })) {
      const s = t.toMillis(), e = s + cfg.interviewMinutes * 60_000;
      if (e > close) break;
      if (s >= earliest && !busy.some((b) => s < b.end.getTime() && e > b.start.getTime())) out.push(new Date(s));
    }
  }
  return out;
}

/** At most MAX_SLOTS, one per day first (rotating the time of day), so the candidate sees real choice. */
export function offerSlots(all: Date[], timezone: string): Date[] {
  const days = new Map<string, Date[]>();
  for (const s of all) {
    const k = DateTime.fromJSDate(s, { zone: timezone }).toISODate()!;
    days.set(k, [...(days.get(k) ?? []), s]);
  }
  const lists = [...days.values()], picked: Date[] = [];
  lists.slice(0, MAX_SLOTS).forEach((l, i) => picked.push(l[Math.floor(l.length * [0.2, 0.7, 0.4, 0.9, 0][i % 5])]));
  for (const s of all) { if (picked.length >= MAX_SLOTS) break; if (!picked.some((p) => +p === +s)) picked.push(s); }
  return picked.sort((a, b) => +a - +b);
}
