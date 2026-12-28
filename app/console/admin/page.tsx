import { redirect } from "next/navigation";

export default function ConsoleAdminIndexPage() {
  redirect("/console/admin/users");
}
