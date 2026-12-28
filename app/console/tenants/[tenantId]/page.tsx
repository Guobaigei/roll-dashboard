import { redirect } from "next/navigation";

import { TenantDetailEditor } from "@/components/operator/TenantDetailEditor";
import { ReplyAuthorityTenantIdSchema } from "@/lib/auth/reply-authority-exchange";

export default async function ConsoleTenantDetailPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  const parsed = ReplyAuthorityTenantIdSchema.safeParse(tenantId);
  if (!parsed.success) {
    redirect("/console/tenants");
  }

  return <TenantDetailEditor key={parsed.data} tenantId={parsed.data} />;
}
