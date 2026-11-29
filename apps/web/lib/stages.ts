export const STAGES = ["new", "parsed", "scored", "draft_ready", "approved", "contacted", "scheduled", "interviewed", "rejected"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  new: "New", parsed: "Parsed", scored: "Scored", draft_ready: "Draft ready", approved: "Approved", contacted: "Contacted",
  scheduled: "Scheduled", interviewed: "Interviewed", rejected: "Rejected",
};
export const NEXT_ACTION: Record<Stage, string> = {
  new: "Waiting for parser", parsed: "Waiting for scorer", scored: "Draft an email", draft_ready: "Review email", approved: "Sending",
  contacted: "Waiting for booking", scheduled: "Interview booked", interviewed: "Decide outcome", rejected: "Closed",
};

/** Moves a person may make by dragging. Everything else is made by an agent, or needs its own confirmed action (send, book, cancel). */
export function canDrag(from: Stage, to: Stage): { ok: true } | { ok: false; why: string } {
  if (from === to) return { ok: false, why: "Already there" };
  if (to === "rejected") {
    if (from === "scheduled") return { ok: false, why: "Cancel the booked interview first (open the candidate)" };
    if (from === "approved") return { ok: false, why: "An email is being sent" };
    return { ok: true };
  }
  if (from === "scheduled" && to === "interviewed") return { ok: true };
  if (from === "rejected" && to === "scored") return { ok: true };
  if (to === "approved" || to === "contacted") return { ok: false, why: "Open the email to approve and send it" };
  if (to === "scheduled") return { ok: false, why: "The candidate books their own slot" };
  return { ok: false, why: "Agents make that move automatically" };
}
