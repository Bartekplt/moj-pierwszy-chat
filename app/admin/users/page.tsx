import Panel, { NoAccess, panelSession } from "../panel";
import { loadAdminAccounts } from "../../../lib/server/admin-data.ts";
import Accounts from "./accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Użytkownicy | Boguś" };

export default async function AdminUsers() {
  const session = await panelSession("users");
  if (!session) return <NoAccess />;
  const accounts = await loadAdminAccounts(session).catch(() => null);
  return <Panel active="users">
    {accounts ? <Accounts accounts={accounts} /> :
      <p className="error" role="alert">Nie udało się pobrać pełnej listy kont. Odśwież stronę.</p>}
  </Panel>;
}
