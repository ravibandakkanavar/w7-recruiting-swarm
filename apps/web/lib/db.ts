import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { need } from "./env";

const g = globalThis as unknown as { __db?: PostgresJsDatabase<typeof schema> };
/** prepare:false is required by Supabase's transaction pooler. */
export function db() {
  return (g.__db ??= drizzle(postgres(need("DATABASE_URL"), { prepare: false, max: 5, idle_timeout: 20 }), { schema }));
}
export type Tx = Parameters<Parameters<PostgresJsDatabase<typeof schema>["transaction"]>[0]>[0];
export type Conn = PostgresJsDatabase<typeof schema> | Tx;

export async function logEvent(c: Conn, applicationId: string, actor: string, type: string, payload: Record<string, unknown> = {}) {
  await c.insert(schema.eventsLog).values({ applicationId, actor, type, payload });
}
export async function enqueue(c: Conn, orgId: string, kind: string, payload: Record<string, string>, dedupeKey?: string) {
  await c.insert(schema.queueJobs).values({ orgId, kind, payload, dedupeKey }).onConflictDoNothing();
}
