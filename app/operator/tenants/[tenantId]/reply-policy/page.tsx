import { redirect } from "next/navigation";

import { ReplyAuthorityTenantIdSchema } from "@/lib/auth/reply-authority-exchange";
import { consoleTenantPageUrl } from "@/lib/console/tenant-links";

export default async function LegacyOperatorTenantReplyPolicyPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  const parsed = ReplyAuthorityTenantIdSchema.safeParse(tenantId);
  redirect(parsed.success ? consoleTenantPageUrl(parsed.data, "reply-policy") : "/console/tenants");
}
