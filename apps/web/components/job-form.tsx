import { saveJob } from "@/app/actions";
import { ActionForm } from "./client";
import { Field, Input, Textarea } from "./ui";

type J = { id: string; title: string; description: string; mustHaveSkills: string[]; minYearsExp: number; draftThreshold: number };
export function JobForm({ job }: { job?: J }) {
  return (
    <ActionForm action={saveJob.bind(null, job?.id ?? null)} submit={job ? "Save and rescore" : "Create job"}>
      <Field label="Title"><Input name="title" required defaultValue={job?.title} /></Field>
      <Field label="Responsibilities and requirements"><Textarea name="description" required rows={10} defaultValue={job?.description} /></Field>
      <Field label="Must-have skills" hint="Separate with commas"><Input name="must_have" defaultValue={job?.mustHaveSkills.join(", ")} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Minimum years of experience"><Input name="min_years" type="number" min={0} max={50} step={0.5} defaultValue={job?.minYearsExp ?? 0} /></Field>
        <Field label="Draft an email automatically at this fit (%)" hint="Nothing is sent without your approval"><Input name="threshold" type="number" min={0} max={100} defaultValue={Math.round((job?.draftThreshold ?? 0.65) * 100)} /></Field>
      </div>
    </ActionForm>
  );
}
