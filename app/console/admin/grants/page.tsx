import { AdminGrantsManager } from "@/components/console/admin/AdminGrantsManager";
import { isUuid } from "@/lib/validation/uuid";

export default async function ConsoleAdminGrantsPage({
  searchParams,
}: {
  searchParams: Promise<{ userId?: string | string[] }>;
}) {
  const { userId } = await searchParams;
  const initialUserId = typeof userId === "string" && isUuid(userId) ? userId : undefined;
  return <AdminGrantsManager initialUserId={initialUserId} />;
}
