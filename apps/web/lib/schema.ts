import { sql } from "drizzle-orm";
import { bigint, boolean, customType, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { STAGES } from "./stages";

// SQL migrations in /db/migrations are the source of truth; this mirrors them for typed queries.
const vector = customType<{ data: string }>({ dataType: () => "vector(1024)" });
const ts = (n: string) => timestamp(n, { withTimezone: true });
const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const num = (n: string) => numeric(n, { mode: "number" });

export const stageEnum = pgEnum("application_stage", STAGES);
export const outreachStatus = pgEnum("outreach_status", ["draft", "approved", "sent", "replied", "failed", "discarded"]);
export const interviewStatus = pgEnum("interview_status", ["proposed", "booked", "attended", "no_show", "cancelled"]);
export const queueStatus = pgEnum("queue_status", ["queued", "running", "done", "failed"]);

export type Experience = { title: string | null; company: string | null; start: string | null; end: string | null; summary: string };
export type Education = { degree: string | null; university: string | null; year: number | null };
export type ScoreBreakdown = { parts: Record<string, number>; weights: Record<string, number>; matched: string[]; missing: string[]; years_exp: number; min_years_exp: number };

export const recruiters = pgTable("recruiters", {
  id: id(), clerkUserId: text("clerk_user_id").notNull(), orgId: text("org_id").notNull(),
  name: text("name").notNull().default(""), email: text("email").notNull().default(""),
  companyName: text("company_name").notNull().default(""), companyTone: text("company_tone").notNull().default("warm and professional"),
  googleRefreshTokenEnc: text("google_refresh_token_enc"), googleEmail: text("google_email"),
  timezone: text("timezone").notNull().default("UTC"),
  workStartHour: integer("work_start_hour").notNull().default(9), workEndHour: integer("work_end_hour").notNull().default(17),
  interviewMinutes: integer("interview_minutes").notNull().default(30), remindersEnabled: boolean("reminders_enabled").notNull().default(true),
});
export type Recruiter = typeof recruiters.$inferSelect;

export const jobs = pgTable("jobs", {
  id: id(), orgId: text("org_id").notNull(), title: text("title").notNull(), description: text("description").notNull(),
  mustHaveSkills: text("must_have_skills").array().notNull().default([]), minYearsExp: num("min_years_exp").notNull().default(0),
  draftThreshold: num("draft_threshold").notNull().default(0.65), embedding: vector("embedding"),
  createdBy: uuid("created_by").notNull(), createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const candidates = pgTable("candidates", {
  id: id(), orgId: text("org_id").notNull(), name: text("name"), email: text("email"), phone: text("phone"), location: text("location"),
  skills: text("skills").array().notNull().default([]), yearsExp: num("years_exp").notNull().default(0),
  education: jsonb("education").$type<Education[]>().notNull().default([]), experience: jsonb("experience").$type<Experience[]>().notNull().default([]),
  resumePath: text("resume_path"), resumeSha256: text("resume_sha256"), resumeText: text("resume_text"),
  parseConfidence: num("parse_confidence"), embedding: vector("embedding"),
  createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const applications = pgTable("applications", {
  id: id(), orgId: text("org_id").notNull(), jobId: uuid("job_id").notNull(), candidateId: uuid("candidate_id").notNull(),
  fitScore: num("fit_score"), scoreBreakdown: jsonb("score_breakdown").$type<ScoreBreakdown>(),
  stage: stageEnum("stage").notNull().default("new"), lastError: text("last_error"),
  createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const outreach = pgTable("outreach", {
  id: id(), applicationId: uuid("application_id").notNull(), subject: text("subject").notNull(), body: text("body").notNull(),
  personalisationPoints: jsonb("personalisation_points").$type<string[]>().notNull().default([]),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]), model: text("model").notNull().default(""),
  status: outreachStatus("status").notNull().default("draft"), providerMsgId: text("provider_msg_id"), lastError: text("last_error"),
  sentAt: ts("sent_at"), deliveredAt: ts("delivered_at"), openedAt: ts("opened_at"), repliedAt: ts("replied_at"),
  createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const interviews = pgTable("interviews", {
  id: id(), applicationId: uuid("application_id").notNull(), recruiterId: uuid("recruiter_id").notNull(),
  gcalEventId: text("gcal_event_id"), meetUrl: text("meet_url"), startAt: ts("start_at"), endAt: ts("end_at"),
  candidateTimezone: text("candidate_timezone"), bookingTokenHash: text("booking_token_hash").notNull(),
  tokenExpiresAt: ts("token_expires_at").notNull(), status: interviewStatus("status").notNull().default("proposed"),
  remindersOn: boolean("reminders_on").notNull().default(true),
  reminder24hAt: ts("reminder_24h_at"), reminder1hAt: ts("reminder_1h_at"), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const eventsLog = pgTable("events_log", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), applicationId: uuid("application_id").notNull(),
  actor: text("actor").notNull(), type: text("type").notNull(), payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const webhookEvents = pgTable("webhook_events", { key: text("key").primaryKey() });

export const queueJobs = pgTable("queue_jobs", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), orgId: text("org_id").notNull(), kind: text("kind").notNull(),
  payload: jsonb("payload").$type<Record<string, string>>().notNull(), dedupeKey: text("dedupe_key"), status: queueStatus("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0), maxAttempts: integer("max_attempts").notNull().default(3),
  runAfter: ts("run_after").notNull().defaultNow(), lockedAt: ts("locked_at"), lastError: text("last_error"), updatedAt: ts("updated_at").notNull().defaultNow(),
});
