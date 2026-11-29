import { and, eq, inArray, sql } from "drizzle-orm";
import { requireRecruiter } from "@/lib/auth";
import { db } from "@/lib/db";
import { applications, interviews } from "@/lib/schema";
import { Card, Title } from "@/components/ui";

export default async function Page() {
  const me = await requireRecruiter();
  const rows = await db().select({ on: interviews.remindersOn, came: sql<number>`(count(*) filter (where ${interviews.status}='attended'))::int`, n: sql<number>`count(*)::int` })
    .from(interviews).innerJoin(applications, eq(applications.id, interviews.applicationId)).where(and(eq(applications.orgId, me.orgId), inArray(interviews.status, ["attended", "no_show"]))).groupBy(interviews.remindersOn);
  return (
    <div className="max-w-2xl">
      <Title sub="Counts only interviews you have marked as attended or no-show.">Show-up rate</Title>
      <div className="grid gap-4 sm:grid-cols-2">{[true, false].map((on) => {
        const r = rows.find((x) => x.on === on);
        return <Card key={String(on)}><h2 className="text-sm text-muted">Reminders {on ? "on" : "off"}</h2><p className="mt-1 text-3xl font-semibold tabular-nums">{r ? `${Math.round((r.came / r.n) * 100)}%` : "No data"}</p><p className="text-sm text-muted">{r ? `${r.came} of ${r.n} attended` : "Mark interview outcomes to see this"}</p></Card>;
      })}</div>
      <p className="mt-4 text-sm text-muted">The design aims for a higher show-up rate through self-booking and reminders. Whether reminders cause a difference needs enough outcomes in both groups, ideally assigned at random.</p>
    </div>
  );
}
