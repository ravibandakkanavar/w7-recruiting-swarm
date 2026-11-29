"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { moveStage } from "@/app/actions";
import { canDrag, NEXT_ACTION, STAGE_LABEL, STAGES, type Stage } from "@/lib/stages";
import { cn } from "@/lib/cn";
import { Alert, Fit } from "./ui";

export type CardData = { id: string; stage: Stage; fit: number | null; error: string | null; candidateId: string; name: string | null; skills: string[]; outreachId: string | null };

function CardView({ c }: { c: CardData }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: c.id, data: c });
  const href = c.stage === "draft_ready" && c.outreachId ? `/outreach/${c.outreachId}` : `/candidates/${c.candidateId}`;
  return (
    <li ref={setNodeRef} data-testid="card" style={transform ? { transform: `translate(${transform.x}px,${transform.y}px)` } : undefined}
      className={cn("rounded-md border border-line bg-card p-3 text-sm", isDragging && "relative z-20 shadow-lg")}>
      <div className="flex items-start justify-between gap-2">
        <Link href={`/candidates/${c.candidateId}`} className="font-medium hover:underline">{c.name ?? "Reading resume…"}</Link>
        <button {...attributes} {...listeners} aria-label={`Move ${c.name ?? "candidate"}`} className="-mr-1 -mt-0.5 cursor-grab touch-none rounded px-1 text-muted hover:bg-line/50">⠿</button>
      </div>
      <div className="mt-1.5"><Fit score={c.fit} /></div>
      {c.skills.length > 0 && <p className="mt-1.5 text-xs text-muted">{c.skills.join(", ")}</p>}
      {c.error ? <p className="mt-2 text-xs text-bad">{c.error}</p> : <Link href={href} className={cn("mt-2 block text-xs", c.stage === "draft_ready" || c.stage === "scored" ? "font-medium text-brand hover:underline" : "text-muted")}>{NEXT_ACTION[c.stage]}</Link>}
    </li>
  );
}
function Column({ stage, cards, from }: { stage: Stage; cards: CardData[]; from: Stage | null }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const allowed = from ? canDrag(from, stage).ok : false;
  return (
    <section ref={setNodeRef} data-testid={`col-${stage}`} aria-label={STAGE_LABEL[stage]}
      className={cn("flex min-w-40 flex-1 flex-col rounded-lg bg-line/40 p-2", from && from !== stage && !allowed && "opacity-45", allowed && "bg-brand-soft", isOver && allowed && "ring-2 ring-brand")}>
      <h2 className="flex justify-between px-1 pb-2 text-sm font-semibold">{STAGE_LABEL[stage]}<span className="font-normal tabular-nums text-muted">{cards.length}</span></h2>
      <ul className="min-h-24 flex-1 space-y-2">{cards.map((c) => <CardView key={c.id} c={c} />)}</ul>
    </section>
  );
}
export function Board({ cards }: { cards: CardData[] }) {
  const router = useRouter(), dndId = useId();
  const [drag, setDrag] = useState<Stage | null>(null), [msg, setMsg] = useState<string | null>(null), [moved, setMoved] = useState<Record<string, Stage>>({}), [, start] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor));
  const shown = cards.map((c) => ({ ...c, stage: moved[c.id] ?? c.stage }));
  function end(e: DragEndEvent) {
    setDrag(null);
    const c = shown.find((x) => x.id === e.active.id), to = e.over?.id as Stage | undefined;
    if (!c || !to || to === c.stage) return;
    const v = canDrag(c.stage, to);
    if (!v.ok) return setMsg(v.why);
    setMsg(null); setMoved((m) => ({ ...m, [c.id]: to }));
    start(async () => {
      const r = await moveStage(c.id, to);
      if (!r.ok) setMsg(r.message ?? "Could not move");
      router.refresh();
      setMoved((m) => { const { [c.id]: _, ...rest } = m; return rest; });
    });
  }
  return (
    <>
      {msg && <div className="mb-3"><Alert tone="warn">{msg}</Alert></div>}
      <DndContext id={dndId} sensors={sensors} onDragStart={(e) => setDrag((e.active.data.current as CardData).stage)} onDragCancel={() => setDrag(null)} onDragEnd={end}>
        <div className="flex gap-3 overflow-x-auto pb-4">{STAGES.map((s) => <Column key={s} stage={s} from={drag} cards={shown.filter((c) => c.stage === s)} />)}</div>
      </DndContext>
    </>
  );
}
