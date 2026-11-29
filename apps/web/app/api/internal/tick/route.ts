import { bearerOk } from "@/lib/crypto";
import { tick } from "@/lib/tick";
export const maxDuration = 60;
async function run(req: Request, secret: string | undefined) {
  if (!bearerOk(req.headers.get("authorization"), secret)) return new Response("Unauthorized", { status: 401 });
  return Response.json(await tick());
}
export const POST = (req: Request) => run(req, process.env.WORKER_SHARED_SECRET); // the worker, every few seconds
export const GET = (req: Request) => run(req, process.env.CRON_SECRET); // Vercel cron, daily fallback
