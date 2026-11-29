import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

const button = cva("inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50", {
  variants: { variant: {
    primary: "bg-brand text-white hover:bg-brand/90", outline: "border border-line bg-card hover:bg-paper",
    danger: "border border-bad/30 bg-card text-bad hover:bg-bad-soft", ghost: "hover:bg-line/50",
  } }, defaultVariants: { variant: "primary" },
});
export const buttonClass = button;
export const Button = ({ className, variant, ...p }: ComponentProps<"button"> & VariantProps<typeof button>) => <button className={cn(button({ variant }), className)} {...p} />;
export const Card = ({ className, ...p }: ComponentProps<"section">) => <section className={cn("rounded-lg border border-line bg-card p-5", className)} {...p} />;
const field = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm";
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(field, className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cn(field, className)} {...p} />;
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select className={cn(field, className)} {...p} />;
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block space-y-1"><span className="text-sm font-medium">{label}</span>{children}{hint && <span className="block text-xs text-muted">{hint}</span>}</label>
);
export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "good" | "warn" | "bad"; children: ReactNode }) {
  const t = { neutral: "bg-line/60 text-ink", good: "bg-brand-soft text-brand", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad" }[tone];
  return <span className={cn("inline-block rounded px-1.5 py-0.5 text-xs font-medium tabular-nums", t)}>{children}</span>;
}
export function Fit({ score }: { score: number | null }) {
  if (score === null) return <Badge>Not scored</Badge>;
  return <Badge tone={score >= 0.75 ? "good" : score >= 0.6 ? "warn" : "neutral"}>{Math.round(score * 100)}% fit</Badge>;
}
export const Title = ({ children, sub, actions }: { children: ReactNode; sub?: ReactNode; actions?: ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">{children}</h1>{sub && <p className="mt-1 text-sm text-muted">{sub}</p>}</div><div className="flex flex-wrap gap-2">{actions}</div></div>
);
export const Alert = ({ tone = "bad", children }: { tone?: "bad" | "warn" | "good"; children: ReactNode }) => (
  <p role={tone === "bad" ? "alert" : "status"} className={cn("rounded-md px-3 py-2 text-sm", { bad: "bg-bad-soft text-bad", warn: "bg-warn-soft text-warn", good: "bg-brand-soft text-brand" }[tone])}>{children}</p>
);
