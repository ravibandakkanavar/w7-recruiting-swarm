import { JobForm } from "@/components/job-form";
import { Card, Title } from "@/components/ui";
import { jobOr404 } from "@/lib/job";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { job } = await jobOr404((await params).id);
  const { embedding: _, ...j } = job;
  return <div className="max-w-2xl"><Title>Edit job</Title><Card><JobForm job={j} /></Card></div>;
}
