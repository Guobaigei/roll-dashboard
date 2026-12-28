import { redirect } from "next/navigation";

import { AdminUsersManager } from "@/components/console/admin/AdminUsersManager";
import { getCurrentUser } from "@/lib/auth/current-user";

export default async function ConsoleAdminUsersPage() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    redirect("/console");
  }

  return <AdminUsersManager currentAdminId={user.id} />;
}
