import { beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { offerSlots, openSlots } from "@/lib/slots";
import { checkDraft, LINK, normaliseDraft, unsupportedPairings } from "@/lib/draft-check";
import { canDrag, STAGES } from "@/lib/stages";
import * as c from "@/lib/crypto";
import { fakesAllowed, useFake } from "@/lib/env";
import { toHtml } from "@/lib/email";

const cfg = { timezone: "America/New_York", workStartHour: 9, workEndHour: 17, interviewMinutes: 30 };
const now = new Date("2026-11-30T14:00:00Z"); // Monday 09:00 New York

describe("slots", () => {
  const all = openSlots(cfg, [], now);
  it("respects lead time, weekdays and working hours in the recruiter's zone", () => {
    expect(all[0].toISOString()).toBe("2026-12-01T14:00:00.000Z");
    for (const s of all) {
      const p = new Intl.DateTimeFormat("en-US", { timeZone: cfg.timezone, weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(s);
      expect(["Sat", "Sun"]).not.toContain(p.find((x) => x.type === "weekday")!.value);
      const h = Number(p.find((x) => x.type === "hour")!.value);
      expect(h).toBeGreaterThanOrEqual(9); expect(h).toBeLessThan(17);
    }
  });
  it("removes overlapping busy time but allows back-to-back", () => {
    const r = openSlots(cfg, [{ start: new Date("2026-12-01T14:15:00Z"), end: new Date("2026-12-01T15:00:00Z") }], now).map((s) => s.toISOString());
    expect(r).not.toContain("2026-12-01T14:00:00.000Z"); expect(r).not.toContain("2026-12-01T14:30:00.000Z");
    expect(r).toContain("2026-12-01T15:00:00.000Z");
  });
  it("keeps 09:00 local across a DST change", () => {
    const s = openSlots(cfg, [], new Date("2026-10-29T12:00:00Z")).map((x) => x.toISOString());
    expect(s).toContain("2026-10-30T13:00:00.000Z"); expect(s).toContain("2026-11-02T14:00:00.000Z");
  });
  it("last slot ends by closing; midnight close works", () => {
    expect(openSlots({ ...cfg, interviewMinutes: 60 }, [], now).some((s) => s.toISOString() === "2026-12-01T21:30:00.000Z")).toBe(false);
    expect(openSlots({ ...cfg, workEndHour: 24 }, [], now).some((s) => s.toISOString() === "2026-12-02T04:30:00.000Z")).toBe(true);
  });
  it("offers at most 5 unique sorted slots", () => {
    const o = offerSlots(all, cfg.timezone);
    expect(o.length).toBe(5); expect(new Set(o.map(Number)).size).toBe(5); expect([...o].sort((a, b) => +a - +b)).toEqual(o);
    expect(offerSlots(all.slice(0, 2), cfg.timezone).length).toBe(2); expect(offerSlots([], cfg.timezone)).toEqual([]);
  });
});

describe("draft checks", () => {
  it("adds a missing booking link", () => expect(normaliseDraft("Hi")).toContain(LINK));
  it("passes a grounded draft", () => expect(checkDraft(`Hi Jo, your 4 years of Go. ${LINK}`, "years 4 Go")).toEqual([]));
  it("flags invented numbers, links, placeholders and length", () => {
    const w = checkDraft(`Pay is 200 at https://evil.test [Name] ${"word ".repeat(160)}`, "4").join(";");
    expect(w).toMatch(/Number/); expect(w).toMatch(/link/); expect(w).toMatch(/placeholder/); expect(w).toMatch(/words/);
  });
});

it("flags a skill tied to an employer only when the resume does not support it", () => {
  const ex = [{ title: "Data Scientist", company: "Brightloom", summary: "Shipped a churn model in SQL" }, { title: "Engineer", company: "Oakline", summary: "" }];
  const f = (b: string) => unsupportedPairings(b, ["SQL", "Airflow", "C++"], ex);
  expect(f("At Brightloom, where you work with Airflow.")).toEqual(["Airflow (Brightloom)"]);
  expect(f("Your SQL churn model at Brightloom stood out.")).toEqual([]);
  expect(f("You used SQL at Oakline.")).toEqual(["SQL (Oakline)"]);
  expect(f("You were a Data Scientist at Brightloom. Your Airflow and C++ skills fit.")).toEqual([]);
  expect(f("A role where you used C++ daily.")).toEqual(["C++ (a past role)"]);
});

describe("stages", () => {
  it("never lets a drag send or book", () => {
    for (const f of STAGES) for (const t of ["approved", "contacted", "scheduled"] as const) expect(canDrag(f, t).ok).toBe(false);
  });
  it("protects booked interviews", () => { expect(canDrag("scheduled", "rejected").ok).toBe(false); expect(canDrag("scored", "rejected").ok).toBe(true); });
});

describe("crypto", () => {
  beforeAll(() => { process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64"); });
  it("round-trips and rejects tampering", () => {
    const e = c.encrypt("secret"); expect(c.decrypt(e)).toBe("secret"); expect(e).not.toBe(c.encrypt("secret"));
    const p = e.split("."); p[3] = Buffer.from("xxxxxx").toString("base64"); expect(() => c.decrypt(p.join("."))).toThrow();
  });
  it("verifies state and bearer", () => {
    const s = c.signState("a"); expect(c.verifyState(s)).toBe("a"); expect(c.verifyState("x" + s)).toBeNull(); expect(c.verifyState("")).toBeNull();
    expect(c.bearerOk("Bearer a", "a")).toBe(true); expect(c.bearerOk("Bearer ", "")).toBe(false); expect(c.bearerOk(null, "a")).toBe(false); expect(c.bearerOk("Bearer b", "a")).toBe(false);
  });
});

it("fakes are refused on Vercel", () => {
  process.env.ALLOW_FAKES = "1"; expect(fakesAllowed()).toBe(true);
  process.env.VERCEL = "1"; expect(fakesAllowed()).toBe(false); expect(() => useFake("NOPE_KEY")).toThrow(/NOPE_KEY/); delete process.env.VERCEL;
  process.env.APP_URL = "https://app.example.com"; expect(fakesAllowed()).toBe(false); delete process.env.APP_URL;
});
it("email html escapes content", () => expect(toHtml("<b>&")).toContain("&lt;b&gt;&amp;"));
