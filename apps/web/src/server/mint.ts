import type { Receipt } from "./trust";

// Legacy simulation receipts only. Live vendors sign mintReceipt in payments.ts.
export async function mintReceipt(receipt: Receipt): Promise<{ tokenId: string }> {
  return { tokenId: `SIM-${String(receipt.number).padStart(4, "0")}` };
}
