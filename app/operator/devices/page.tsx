import { redirect } from "next/navigation";

export default function LegacyOperatorDevicesPage() {
  redirect("/console/devices");
}
