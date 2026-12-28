import { redirect } from "next/navigation";

import { TenantReplyPolicyEditor } from "@/components/operator/TenantReplyPolicyEditor";
import { ReplyAuthorityTenantIdSchema } from "@/lib/auth/reply-authority-exchange";

export default async function ConsoleTenantReplyPolicyPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  const parsed = ReplyAuthorityTenantIdSchema.safeParse(tenantId);
  if (!parsed.success) {
    redirect("/console/tenants");
  }

  return <TenantReplyPolicyEditor key={parsed.data} tenantId={parsed.data} />;
}
