import { TenantList } from "@/components/operator/TenantList";

export default async function OperatorPage({
  searchParams,
}: {
  searchParams: Promise<{ selectTenant?: string | string[]; section?: string | string[] }>;
}) {
  const { selectTenant, section } = await searchParams;
  return (
    <TenantList
      selectTenant={typeof selectTenant === "string" ? selectTenant : undefined}
      section={section === "reply-policy" ? section : undefined}
    />
  );
}
