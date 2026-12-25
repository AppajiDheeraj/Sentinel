"use client";

// The delivery NFT, drawn as a ticket. Both the live receipt (PaymentCard) and the simulated one (ReceiptCard) use it.
import { BadgeCheck, Link2, CircleSlash, Loader, TriangleAlert } from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { AgentAvatar } from "./Avatar";
import type { StateId } from "./bloub/states";
import type { MascotId } from "./crew";

export type TicketState = "waiting" | "expected" | "pending" | "minted" | "skipped" | "failed";

const BADGE: Record<TicketState, { label: string; icon: ReactNode }> = {
  waiting: { label: "Ready to mint", icon: null },
  expected: { label: "Waiting for the vendor", icon: null },
  pending: { label: "Minting on Base Sepolia", icon: <Loader size={12} className="spin" aria-hidden /> },
  minted: { label: "Minted", icon: <BadgeCheck size={12} aria-hidden /> },
  skipped: { label: "No NFT for this vendor", icon: <CircleSlash size={12} aria-hidden /> },
  failed: { label: "Mint failed", icon: <TriangleAlert size={12} aria-hidden /> },
};

// The mint celebration: tumble through the rings, burst, wink, then settle into the still artwork.
const CELEBRATION: [StateId, number][] = [["orbit", 3400], ["burst", 2600], ["wink", 1200], ["idle", 600]];
const FRESH = 2 * 60_000;
const celebrated = new Set<string>();
const canMove = () => typeof matchMedia !== "undefined" && !matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Plays once for an NFT minted moments ago, and again whenever `play` is called. */
function useCelebration(id: string, minted: boolean, paidAt: number) {
  const [step, setStep] = useState(-1);
  useEffect(() => {
    if (!minted || celebrated.has(id) || Date.now() - paidAt > FRESH || !canMove()) return;
    celebrated.add(id);
    setStep(0);
  }, [id, minted, paidAt]);
  useEffect(() => {
    if (step < 0) return;
    const timer = setTimeout(() => setStep(step + 1 < CELEBRATION.length ? step + 1 : -1), CELEBRATION[step][1]);
    return () => clearTimeout(timer);
  }, [step]);
  return { act: step < 0 ? undefined : CELEBRATION[step][0], play: () => setStep(current => current < 0 ? 0 : current) };
}

/** Token number as an odometer: each digit spins through one full turn before it lands. */
function RollingNumber({ value }: { value: string }) {
  return <span className="ticket-roll" role="img" aria-label={value}>{[...value].map((digit, i) => {
    const reel = Array.from({ length: 11 + Number(digit) }, (_, n) => n % 10);
    return <span key={i}><span style={{ "--end": `${-100 * (reel.length - 1) / reel.length}%`, "--i": i } as CSSProperties}>
      {reel.map((n, row) => <b key={row}>{n}</b>)}
    </span></span>;
  })}</span>;
}

export function DeliveryTicket({ id, mascot, paidAt, state, art, vendor, title, amount, rows, tokenId, network, links, children }: {
  id: string;
  mascot: MascotId;
  paidAt: number;
  state: TicketState;
  art: string;
  vendor: string;
  title: string;
  amount: string;
  rows: [string, ReactNode][];
  tokenId?: string;
  network: string;
  links: { label: string; href: string }[];
  children?: ReactNode;
}) {
  const badge = BADGE[state];
  const { act, play } = useCelebration(id, state === "minted", paidAt);
  // eslint-disable-next-line @next/next/no-img-element -- the vendor mascot, as a still SVG
  const still = <img src={art} alt="" width={88} height={88} />;
  return (
    <article className="ticket" data-state={state} data-celebrating={act ? "" : undefined} aria-label={`Delivery NFT for ${title}: ${badge.label}`}>
      <div className="ticket-art">
        {state === "minted" && canMove() ? (
          <button type="button" className="ticket-mascot" aria-label="Replay the mint celebration" onClick={play}>
            {act ? <AgentAvatar id={mascot} size={88} state={act} paper="#ffffff" /> : still}
          </button>
        ) : <span className="ticket-mascot">{still}</span>}
        <span className="ticket-badge" role="status">{badge.icon}{badge.label}</span>
        <span className="ticket-vendor">{vendor}</span>
      </div>
      <div className="ticket-body">
        <div className="ticket-title">
          <h3>{title}</h3>
          <strong>{amount}</strong>
        </div>
        <dl className="ticket-rows">
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </div>
      <div className="ticket-stub">
        <span className="ticket-number" aria-label={tokenId ? `Token ${tokenId}` : "Not minted yet"}>
          <small>Token</small><span><i aria-hidden>#</i>{act && tokenId && /^\d+$/.test(tokenId) ? <RollingNumber value={tokenId} /> : tokenId ?? "—"}</span>
        </span>
        <span className="ticket-network">{network}</span>
        {links.length > 0 && <span className="ticket-links">
          {links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noreferrer"><Link2 size={13} aria-hidden />{link.label}</a>)}
        </span>}
      </div>
      {children && <div className="ticket-actions">{children}</div>}
    </article>
  );
}
