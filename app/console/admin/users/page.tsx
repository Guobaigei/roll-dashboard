import { redirect } from "next/navigation";

import { AdminUsersManager } from "@/components/console/admin/AdminUsersManager";
import { getCurrentUser } from "@/lib/auth/current-user";

export const dynamic = "force-dynamic";

export default async function ConsoleAdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    redirect("/console");
  }

  const params = await searchParams;
  const initialStatusFilter =
    params.status === "active" || params.status === "disabled" || params.status === "pending_setup"
      ? params.status
      : "all";

  return <AdminUsersManager currentAdminId={user.id} initialStatusFilter={initialStatusFilter} />;
}
