import { TenantReplyPolicyEditor } from "@/components/operator/TenantReplyPolicyEditor";
import { resolveTenantPage, type TenantPageProps } from "@/lib/operator/tenant-page";

export default async function TenantReplyPolicyPage(props: TenantPageProps) {
  const { tenantId, tokenId } = await resolveTenantPage(props, "reply-policy");
  return (
    <TenantReplyPolicyEditor key={`${tenantId}:${tokenId}`} tenantId={tenantId} tokenId={tokenId} />
  );
}
