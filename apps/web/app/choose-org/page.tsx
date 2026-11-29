import { OrganizationList } from "@clerk/nextjs";
export default function Page() {
  return <main className="grid min-h-screen place-items-center"><OrganizationList hidePersonal afterSelectOrganizationUrl="/jobs" afterCreateOrganizationUrl="/jobs" /></main>;
}
