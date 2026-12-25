import { redirect } from "next/navigation";
import { isOwner } from "../../../server/dashboard";
import { curatorAccess } from "../../../server/curator";
import { readRegistrations } from "../../../server/vendor-registration";
import { Curator } from "../../../dashboard/Curator";

export default async function CuratorPage() {
  const wallet = await isOwner();
  if (!wallet) redirect("/dashboard");
  const access = await curatorAccess(wallet).catch(() => undefined);
  if (access === null) redirect("/dashboard");
  const rows = access && await readRegistrations().catch(() => undefined);
  if (!access || !rows) return <main className="page">
    <p role="alert">Could not verify curator access or load applications.</p>
    <a className="btn secondary" href="/curator">Retry</a>
  </main>;
  const pending = rows.filter(row => row.status === "pending").map(({ proof, ...row }) => row);
  return <Curator curator={access.curator} pending={pending} />;
}
