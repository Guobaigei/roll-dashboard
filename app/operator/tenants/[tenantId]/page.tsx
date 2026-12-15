import { TenantDetailEditor } from "@/components/operator/TenantDetailEditor";
import { resolveTenantPage, type TenantPageProps } from "@/lib/operator/tenant-page";

export default async function TenantDetailPage(props: TenantPageProps) {
  const { tenantId, tokenId } = await resolveTenantPage(props);
  return (
    <TenantDetailEditor key={`${tenantId}:${tokenId}`} tenantId={tenantId} tokenId={tokenId} />
  );
}
