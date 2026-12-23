import { Dashboard } from "../../../dashboard/Dashboard";
import { Login } from "../../../dashboard/Login";
import { dashboardConfigured, isOwner } from "../../../server/dashboard";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!await isOwner()) return <Login configured={dashboardConfigured()} />;
  return <Dashboard />;
}
