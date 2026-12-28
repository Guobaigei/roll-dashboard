import { ConsoleDeviceManager } from "@/components/console/ConsoleDeviceManager";

export const dynamic = "force-dynamic";

export default async function ConsoleDevicesPage({
  searchParams,
}: {
  searchParams: Promise<{ enroll?: string }>;
}) {
  const params = await searchParams;
  const initialEnrollMode = params.enroll === "code" ? "code" : undefined;

  return <ConsoleDeviceManager initialEnrollMode={initialEnrollMode} />;
}
