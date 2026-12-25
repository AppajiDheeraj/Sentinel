import { chainClient, contractAddress } from "@sentinel/engine/config";
import { invalidateRegistry, vendorFileKey, verifyCard } from "@sentinel/engine/registry";
import { registryAbi } from "@sentinel/engine/sentinel-abi";
import { isAddressEqual, type Address } from "viem";
import { accountStore } from "./accounts";
import { DashboardError } from "./dashboard";
import type { Registration } from "./vendor-registration";

export async function curatorAccess(wallet: Address, getClient = chainClient) {
  try {
    const client = await getClient();
    const address = contractAddress("REGISTRY");
    const curator = await client.readContract({ address, abi: registryAbi, functionName: "curator" });
    return isAddressEqual(wallet, curator) ? { address, client, curator } : null;
  } catch {
    throw new DashboardError("Could not verify the Base Sepolia registry curator.", 503);
  }
}

export type Decision = { wallet: Address; id: string; action: "prepare" | "approve" | "reject" };

export async function decide(access: NonNullable<Awaited<ReturnType<typeof curatorAccess>>>, decision: Decision, getStore = accountStore) {
  const db = await getStore();
  const key = vendorFileKey(decision.wallet);
  const lock = await db.acquireLock(key + ":review", 30_000);
  if (!lock) throw new DashboardError("Another review is in progress. Refresh and try again.", 409);
  try {
    const row = await db.get<Registration>(key);
    if (!row || row.id !== decision.id || row.status !== "pending" || !isAddressEqual(row.wallet, decision.wallet)) {
      throw new DashboardError("This application is no longer pending. Refresh the list.", 409);
    }
    const entry = await access.client.readContract({
      address: access.address, abi: registryAbi, functionName: "getVendor", args: [row.wallet],
    }).catch(() => { throw new DashboardError("Could not check the registry. Refresh and try again.", 503); });

    if (decision.action === "reject") {
      if (entry.listed) throw new DashboardError("This wallet is already listed. Rejection cannot remove it.", 409);
      row.status = "rejected";
    } else {
      if (!await verifyCard(row.name, row.wallet, row.proof)) throw new DashboardError("Invalid vendor wallet proof.", 422);
      // Recover a successful transaction even if the browser closed before saving the decision.
      if (!entry.listed) {
        if (decision.action !== "prepare") throw new DashboardError("Listing not yet visible. Check BaseScan and retry approval to sync.", 409);
        if (process.env.SENTINEL_LIVE_PAYMENTS !== "true") throw new DashboardError("Live transactions are disabled.", 403);
        return { status: "pending", registry: access.address };
      }
      if (entry.name !== row.name || entry.agentCard !== row.agentCard) {
        throw new DashboardError("The registry lists this wallet with different details.", 409);
      }
      row.status = "approved";
    }
    await db.set(key, { ...row, reviewedBy: access.curator, reviewedAt: Date.now() });
    if (row.status === "approved") invalidateRegistry();
    return { status: row.status };
  } finally {
    await db.releaseLock(lock);
  }
}
