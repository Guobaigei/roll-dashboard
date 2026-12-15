import { redirect } from "next/navigation";

import { isUuid } from "@/lib/validation/uuid";

export type TenantPageProps = {
  params: Promise<{ tenantId: string }>;
  searchParams: Promise<{ tokenId?: string | string[] }>;
};

export async function resolveTenantPage(
  { params, searchParams }: TenantPageProps,
  section?: "reply-policy",
) {
  const [{ tenantId }, { tokenId }] = await Promise.all([params, searchParams]);
  // Only legacy links without a token can automatically resolve to a single grant.
  if (tokenId === undefined) {
    const query = new URLSearchParams({ selectTenant: tenantId });
    if (section) query.set("section", section);
    redirect(`/operator?${query}`);
  }
  if (typeof tokenId !== "string" || !isUuid(tokenId)) redirect("/operator");

  return { tenantId, tokenId };
}
