"use client";

import { ReceiptCard } from "./ReceiptCard";
import type { Receipt, ReceiptAction, VendorRecord } from "./api";

export function ReceiptsView({ receipts, vendors, busy, onAction }: {
  receipts: Receipt[];
  vendors: VendorRecord[];
  busy: string | null;
  onAction: (id: string, change: ReceiptAction) => void;
}) {
  return (
    <div className="page">
      <p className="page-lead">Each approved order gets a receipt. Minting is simulated until the NFT contract is ready.</p>
      {!receipts.length && <div className="panel-empty">No receipts yet. They appear after an order is approved.</div>}
      <ul className="tile-grid">
        {receipts.map((receipt) => (
          <li key={receipt.id}>
            <ReceiptCard receipt={receipt} tier={vendors.find((v) => v.id === receipt.sellerId)?.tier}
              busy={busy === receipt.id} onAction={(change) => onAction(receipt.id, change)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
