import type { Receipt } from "./trust";

/**
 * Minting connection point. Replace the body with the real mint once the contract is ready.
 * It is simulated today: nothing is written on chain.
 */
export async function mintReceipt(receipt: Receipt): Promise<{ tokenId: string }> {
  return { tokenId: `SIM-${String(receipt.number).padStart(4, "0")}` };
}
