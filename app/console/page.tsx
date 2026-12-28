import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/current-user";
import { userHasGrantedTenants } from "@/lib/console/tenant-access";

export const dynamic = "force-dynamic";

export default async function ConsoleIndexPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const hasTenants = await userHasGrantedTenants(user.id);
  redirect(hasTenants ? "/console/tenants" : "/console/devices");
}
