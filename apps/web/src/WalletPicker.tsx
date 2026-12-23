"use client";

import { useEffect, useRef, useState } from "react";
import { discoverWallets, type WalletOption } from "./wallets";

export function WalletPicker({ onSelect, onCancel }: { onSelect: (wallet: WalletOption) => void; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  useEffect(() => {
    const stop = discoverWallets(window, setWallets);
    const element = dialog.current!;
    element.showModal();
    return () => { stop(); element.close(); };
  }, []);

  return <dialog ref={dialog} aria-label="Choose a wallet" onCancel={onCancel}
    style={{ colorScheme: "dark", color: "#fafafa", background: "#171717", width: "min(340px, 88vw)", margin: "auto", padding: 22, border: 0, borderRadius: 18, boxSizing: "border-box", boxShadow: "0 12px 60px #0003" }}>
    <div style={{ display: "grid", gap: 12 }}>
      <strong>Choose a wallet</strong>
      {!wallets.length && <p role="status">No Ethereum wallets detected. Enable a wallet extension and reload this page.</p>}
      {wallets.map(({ name, provider }, index) =>
        <button type="button" key={index} onClick={() => onSelect({ name, provider })}
          style={{ padding: 14, borderRadius: 10, background: "#252525", color: "#fafafa", border: "1px solid #404040", cursor: "pointer", overflowWrap: "anywhere" }}>
          {name}
        </button>)}
      <button type="button" className="btn secondary" style={{ color: "#eee", background: "transparent" }} onClick={onCancel}>Cancel</button>
    </div>
  </dialog>;
}
