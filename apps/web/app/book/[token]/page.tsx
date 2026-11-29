import type { Metadata } from "next";
import { bookingState, findBooking, slotsFor } from "@/lib/booking";
import { Picker } from "@/components/picker";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Book your interview", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, b = await findBooking(token), state = b ? bookingState(b) : "closed";
  let slots: Date[] = [], error = false;
  if (b && state === "open") try { slots = await slotsFor(b); } catch { error = true; }
  return (
    <main className="mx-auto max-w-lg px-4 py-16"><Card>
      {!b || state === "closed" ? <><h1 className="text-xl font-semibold">This link is no longer active</h1><p className="mt-2 text-sm text-muted">Please reply to the email you received and we will help.</p></>
        : <><h1 className="text-xl font-semibold">{b.job.title} interview</h1><p className="mt-1 text-sm text-muted">{b.r.interviewMinutes} minutes with {b.r.name}{b.r.companyName && `, ${b.r.companyName}`}</p>
          {error ? <p className="mt-6 text-sm">We could not load times just now. Please try again in a few minutes.</p>
            : <Picker token={token} slots={slots.map((s) => s.toISOString())} booked={state === "booked" ? b.iv.startAt!.toISOString() : null} meetUrl={b.iv.meetUrl} />}</>}
    </Card></main>
  );
}
