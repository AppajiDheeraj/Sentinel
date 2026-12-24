"use client";

import { useEffect, useState } from "react";
import { WalletPicker } from "../WalletPicker";
import type { WalletOption } from "../wallets";
import type { Refund } from "../refund";
import { formatUsdc, shortWallet } from "./api";
import { reclaim, refundStatus, scan, walletError } from "./chain";

export function RefundPanel({ id, buyer }: { id: string; buyer: string }) {
  const [refund, setRefund] = useState<Refund>();
  const [offline, setOffline] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hash, setHash] = useState("");
  const [returned, setReturned] = useState("");

  useEffect(() => {
    if (busy || choosing || returned) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await refundStatus(id);
        if (!active) return;
        setOffline(false);
        setRefund(result);
        if (!result.method) return;
      } catch {
        if (active) { setOffline(true); setRefund(undefined); }
      }
      if (active) timer = setTimeout(refresh, 15_000);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [id, busy, choosing, returned]);

  async function submit(option: WalletOption) {
    setChoosing(false);
    if (!refund?.method || refund.owner !== buyer || !refund.live) return;
    setBusy(true);
    setError("");
    setHash("");
    setNotice("Connecting to " + option.name);
    try {
      setReturned(await reclaim(id, refund, option.provider, setNotice, setHash));
    } catch (e) {
      setError(walletError(e));
      setRefund(undefined);
    } finally {
      setNotice("");
      setBusy(false);
    }
  }

  return <section className="refund-panel" aria-label="Mandate refund">
    <div className="receipt-head">
      <span>Refundable</span>
      <strong>{returned ? "0 USDC" : refund ? formatUsdc(refund.amount) : offline ? "Unavailable" : "Checking…"}</strong>
    </div>
    {returned ? <p role="status">{formatUsdc(returned)} returned to {shortWallet(buyer)}. Mandate ended.</p>
      : !refund ? offline && <p role="status">Could not read the balance. Retrying automatically.</p>
      : !refund.method ? <p>{refund.status} · No funds to reclaim.</p>
      : refund.owner !== buyer ? <p role="alert">The mandate owner does not match this task.</p>
      // An expired mandate can never pay, so its deposit stays reclaimable even if nothing was bought.
      : !refund.paid && refund.method === "revoke" ? <p>{refund.status} · You can reclaim what is left after a payment is made or the mandate expires.</p>
      : <>
        <p>{refund.status} · {refund.method === "revoke" ? "Reclaiming permanently stops further payments." : "Close this expired mandate."} The remaining balance goes to <span title={buyer}>{shortWallet(buyer)}</span>.</p>
        <button className="btn secondary" type="button" disabled={busy || !refund.live} onClick={() => setChoosing(true)}>
          {busy ? "Reclaiming…" : "Reclaim " + formatUsdc(refund.amount)}
        </button>
        {!refund.live && <p>Live transactions are disabled.</p>}
      </>}
    {choosing && <WalletPicker onCancel={() => setChoosing(false)} onSelect={submit} />}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {hash && <a className="tile-link" href={scan + hash} target="_blank" rel="noreferrer">Refund transaction on BaseScan ↗</a>}
  </section>;
}
