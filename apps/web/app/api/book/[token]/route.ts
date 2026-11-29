import { IANAZone } from "luxon";
import { z } from "zod";
import { book } from "@/lib/booking";
export const maxDuration = 60;
const Body = z.object({ start: z.iso.datetime(), tz: z.string().max(60).refine((t) => IANAZone.isValidZone(t)) });
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ message: "Please choose a time." }, { status: 400 });
  try {
    const r = await book((await params).token, p.data.start, p.data.tz);
    return Response.json({ message: r.message }, { status: r.ok ? 200 : 409 });
  } catch { return Response.json({ message: "Something went wrong. Please try again." }, { status: 500 }); }
}
