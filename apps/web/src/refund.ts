import { mandateAbi } from "@sentinel/engine/sentinel-abi";
import type { chainClient } from "@sentinel/engine/config";
import type { Address } from "viem";

export async function readRefund(client: Awaited<ReturnType<typeof chainClient>>, address: Address, id: bigint) {
  const { number, timestamp } = await client.getBlock();
  const mandate = await client.readContract({
    address, abi: mandateAbi, functionName: "getMandate", args: [id], blockNumber: number,
  });
  const open = mandate.status === 1 || mandate.status === 2;
  const expired = open && timestamp >= mandate.expiresAt;
  const amount = open ? mandate.budget - mandate.spent : BigInt(0);
  const status = expired ? "Expired" : ["Not found", "Active", "Paused", "Revoked", "Closed"][mandate.status];
  const method = amount > 0 ? expired ? "closeExpired" as const : "revoke" as const : null;
  return { address, owner: mandate.owner, status, amount: String(amount), method, paid: mandate.spent > 0 };
}

export type Refund = Awaited<ReturnType<typeof readRefund>> & { live: boolean };
