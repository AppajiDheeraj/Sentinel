import { Dashboard } from "../../../dashboard/Dashboard";
import { Login } from "../../../dashboard/Login";
import { isOwner } from "../../../server/dashboard";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ new?: string; task?: string; vendor?: string }> }) {
  const account = await isOwner();
  if (!account) return <Login />;
  const query = await searchParams;
  return <Dashboard key={account} account={account} startWithForm={query.new === "1"} targetTask={query.task} targetVendor={query.vendor} />;
}
