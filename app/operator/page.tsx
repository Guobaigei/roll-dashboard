import { redirect } from "next/navigation";

import { ReplyAuthorityTenantIdSchema } from "@/lib/auth/reply-authority-exchange";
import { consoleTenantPageUrl } from "@/lib/console/tenant-links";

export default async function LegacyOperatorPage({
  searchParams,
}: {
  searchParams: Promise<{ selectTenant?: string | string[]; section?: string | string[] }>;
}) {
  const { selectTenant, section } = await searchParams;
  if (typeof selectTenant === "string") {
    const parsed = ReplyAuthorityTenantIdSchema.safeParse(selectTenant);
    if (parsed.success) {
      redirect(
        consoleTenantPageUrl(parsed.data, section === "reply-policy" ? "reply-policy" : undefined),
      );
    }
  }
  redirect("/console");
}
