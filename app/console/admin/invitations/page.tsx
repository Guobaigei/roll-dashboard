import { AdminInvitationsManager } from "@/components/console/admin/AdminInvitationsManager";

export const dynamic = "force-dynamic";

type InvitationsPageProps = {
  searchParams: Promise<{ tab?: string; requestId?: string }>;
};

export default async function ConsoleAdminInvitationsPage({ searchParams }: InvitationsPageProps) {
  const params = await searchParams;
  const initialRequestId = params.requestId?.trim() || undefined;
  const initialTab = params.tab === "requests" || initialRequestId ? "requests" : "invitations";

  return <AdminInvitationsManager initialRequestId={initialRequestId} initialTab={initialTab} />;
}
