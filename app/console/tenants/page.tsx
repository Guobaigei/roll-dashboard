import { ConsoleTenantList } from "@/components/console/ConsoleTenantList";
import { getCurrentUser } from "@/lib/auth/current-user";

export const dynamic = "force-dynamic";

export default async function ConsoleTenantsPage() {
  const user = await getCurrentUser();
  return <ConsoleTenantList isAdmin={user?.role === "admin"} />;
}
