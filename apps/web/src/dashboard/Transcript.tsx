"use client";

import { ArrowRightLeft, Check, ChevronDown, CircleSlash, Clock, Loader, ShieldCheck, ShieldX, TrendingDown, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { TIERS } from "@sentinel/engine/trust";
import { products, sellers, type Exchange } from "@sentinel/engine/sellers";
import type { AgentNote, TaskProgress } from "@sentinel/engine/slack";
import { AgentAvatar, FaceStack } from "./Avatar";
import { formatUsdc, shortWallet, type Receipt, type ReceiptAction, type TaskDetail, type VendorRecord } from "./api";
import { ReceiptCard } from "./ReceiptCard";
import { agentId, CREW, participant, type MascotId } from "./crew";
import { Inline } from "./inline";

type Entry = TaskDetail["log"][number];
/** What the chat needs to show an order's NFT, review and demote controls. */
export type Orders = {
  receipts: Receipt[];
  vendors: VendorRecord[];
  busy: string | null;
  onReceipt: (id: string, change: ReceiptAction) => void;
  onDemote: (sellerId: string, runId: string) => void;
};
type Props = { detail: TaskDetail; awaiting: boolean; deciding: string | null; onDecide: (runId: string, approve: boolean) => void; orders: Orders };

const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDay = (t: number) => {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? "Today" : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
};

export function Transcript({ detail, awaiting, deciding, onDecide, orders }: Props) {
  const { log } = detail;
  return (
    <div className="transcript" aria-live="polite">
      {log.length > 0 && <div className="time-sep">{fmtDay(log[0].at)} {fmtTime(log[0].at)}</div>}
      {log.map((entry, i) => {
        const next = log[i + 1];
        const lastOfRun = !(next && (next.kind === "bot" || next.kind === "run")) && !(awaiting && !next);
        return <Row key={entry.id} entry={entry} detail={detail} showAvatar={lastOfRun} deciding={deciding} onDecide={onDecide} orders={orders} />;
      })}
      {awaiting && <Typing />}
    </div>
  );
}

function Typing() {
  return (
    <div className="row bot enter">
      <span className="row-avatar"><AgentAvatar id="sentinel" size={28} typing /></span>
      <div className="bubble bubble-bot typing" role="img" aria-label="Sentinel is thinking">
        <span className="typing-dots"><span /><span /><span /></span>
      </div>
    </div>
  );
}

function Row({ entry, detail, showAvatar, deciding, onDecide, orders }: { entry: Entry; detail: TaskDetail; showAvatar: boolean } & Pick<Props, "deciding" | "onDecide" | "orders">) {
  switch (entry.kind) {
    case "user":
      return (
        <div className="row user enter">
          <div className="user-stack">
            <div className="bubble bubble-user">{entry.text}</div>
            <span className="bubble-meta">{entry.source === "slack" ? "From Slack" : "From the dashboard"} · {fmtTime(entry.at)}</span>
          </div>
        </div>
      );
    case "bot":
      return <BotBubble text={entry.text} showAvatar={showAvatar} />;
    case "event":
      return (
        <div className="event enter">
          <span className="event-icon"><ArrowRightLeft size={14} /></span>
          <span className="event-text">{entry.text}</span>
        </div>
      );
    case "run": {
      const run = detail.runs[entry.id];
      if (!run || run.status === "working") return <Working quote={!!entry.quote} />;
      if (!run.quote) return <PlanReply run={run} showAvatar={showAvatar} />;
      return <PaymentCard run={run} detail={detail} runId={entry.id} deciding={deciding === entry.id} onDecide={onDecide} orders={orders} />;
    }
  }
}

function BotBubble({ text, showAvatar }: { text: string; showAvatar: boolean }) {
  return (
    <div className="row bot enter">
      <span className="row-avatar">{showAvatar && <AgentAvatar id="sentinel" size={28} />}</span>
      <div className="bubble bubble-bot"><Inline text={text} /></div>
    </div>
  );
}

function Working({ quote }: { quote: boolean }) {
  const ids = quote ? (["negotiator", "guardian"] as const) : (["planner", "scout"] as const);
  return (
    <div className="delegation enter">
      <div className="event">
        <FaceStack ids={[...ids]} size={18} />
        <span className="shimmer">Consulting {CREW[ids[0]].name} and {CREW[ids[1]].name}…</span>
      </div>
    </div>
  );
}

function PlanReply({ run, showAvatar }: { run: TaskProgress; showAvatar: boolean }) {
  const planner = run.notes?.find((n) => n.agent === "Planner")?.text;
  const text = run.status === "plan" && planner ? planner : run.summary ?? run.detail;
  return (
    <>
      <BotBubble text={text} showAvatar={showAvatar && !run.notes?.length} />
      <Activity run={run} />
    </>
  );
}

const PILL: Record<string, { tone: string; label: string; icon: React.ReactNode }> = {
  authorization: { tone: "warn", label: "On-chain authorization required", icon: <Clock size={13} /> },
  approval: { tone: "warn", label: "Approval needed", icon: <Loader size={13} className="spin" /> },
  passed: { tone: "success", label: "Simulation passed", icon: <ShieldCheck size={13} /> },
  rejected: { tone: "danger", label: "Contract refused", icon: <ShieldX size={13} /> },
  outside: { tone: "danger", label: "Outside task limits", icon: <TriangleAlert size={13} /> },
  declined: { tone: "neutral", label: "You rejected it", icon: <CircleSlash size={13} /> },
  expired: { tone: "neutral", label: "Expired", icon: <Clock size={13} /> },
  unavailable: { tone: "warn", label: "Unavailable", icon: <TriangleAlert size={13} /> },
};

function PaymentCard({ run, detail, runId, deciding, onDecide, orders }: { run: TaskProgress; detail: TaskDetail; runId: string; deciding: boolean; onDecide: Props["onDecide"]; orders: Orders }) {
  const [open, setOpen] = useState(true);
  const quote = run.quote!;
  const { task } = detail;
  const offer = run.offer;
  const vendor = task.vendors.find((v) => v.wallet.toLowerCase() === quote.payee.toLowerCase());
  const seller = sellers.find(seller => seller.id === offer?.sellerId);
  const pending = run.status === "approval";
  const pill = PILL[run.status ?? "unavailable"] ?? PILL.unavailable;
  const [summary, ...rest] = (run.summary ?? run.detail).split("\n\n");
  return (
    <div className="row bot wide enter">
      <span className="row-avatar"><AgentAvatar id="sentinel" size={28} /></span>
      <div className="payment">
        <div className="stacked" data-active={pending || undefined}>
          {pending && (
            <>
              <div className="qstack-ghost" style={{ ["--i" as string]: 1 }} aria-hidden />
              <div className="qstack-ghost" style={{ ["--i" as string]: 2 }} aria-hidden />
            </>
          )}
          <div className="card approval" data-tone={pill.tone}>
            <div className="approval-head">
              <div className="approval-title">{pending ? `Approve ${formatUsdc(quote.amount)}?` : `${formatUsdc(quote.amount)} to ${seller?.name ?? vendor?.name ?? "an unlisted wallet"}`}</div>
              <span className={`status-pill ${pill.tone}`}>{pill.icon} {pill.label}</span>
            </div>
            {offer && <div className="approval-sub">{offer.quantity} × {products[offer.product]} · {offer.deliveryHours}h delivery estimate</div>}
            {offer && !vendor && run.notes?.find(note => note.agent === "Guardian") &&
              <div className="approval-sub">{run.notes.find(note => note.agent === "Guardian")?.text}</div>}
            <div className="approval-sub"><Inline text={summary} /></div>
            <button className="disclosure" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              <ChevronDown size={14} className="disclosure-chev" /> {open ? "Hide the breakdown" : "Show the breakdown"}
            </button>
            {open && (
              <div className="breakdown">
                <div className="breakdown-row"><span>Vendor</span><span>{vendor ? <><Check size={12} className="verified" /> {vendor.name}</> : "Not on the approved list"}</span></div>
                {offer && <div className="breakdown-row"><span>Offer expires</span><span>{new Date(offer.expiresAt).toLocaleString()}</span></div>}
                <div className="breakdown-row"><span>Receiving wallet</span><span className="mono" title={quote.payee}>{shortWallet(quote.payee)}</span></div>
                <div className="breakdown-row"><span>Per-payment cap</span><span>{formatUsdc(task.cap)}</span></div>
                <div className="breakdown-row"><span>Task budget</span><span>{formatUsdc(task.budget)}</span></div>
                <div className="breakdown-row" data-total><span>Quote</span><span>{formatUsdc(quote.amount)}</span></div>
              </div>
            )}
            <div className="approval-foot">
              {rest.length ? rest.join(" ") : pending ? "Approving runs a contract simulation. The mandate contract can still refuse it." : "Simulation only. No USDC moved."}
            </div>
            {pending && (
              <div className="approval-actions">
                <button className="btn light" disabled={deciding} onClick={() => onDecide(runId, true)}>
                  {deciding ? <Loader size={14} className="spin" /> : null} Approve {formatUsdc(quote.amount)}
                </button>
                <button className="btn secondary" disabled={deciding} onClick={() => onDecide(runId, false)}>Reject</button>
              </div>
            )}
          </div>
        </div>
        <OrderOutcome run={run} runId={runId} orders={orders} />
        <Activity run={run} />
      </div>
    </div>
  );
}

/** An approved order shows its NFT and review; an order that ends without one offers a demotion. */
function OrderOutcome({ run, runId, orders }: { run: TaskProgress; runId: string; orders: Orders }) {
  const receipt = orders.receipts.find((r) => r.id === runId);
  const sellerId = receipt?.sellerId ?? run.offer?.sellerId;
  const vendor = orders.vendors.find((v) => v.id === sellerId);
  if (receipt) {
    return <ReceiptCard receipt={receipt} tier={vendor?.tier} busy={orders.busy === runId} onAction={(change) => orders.onReceipt(runId, change)} />;
  }
  // Still open, or an order that went through: nothing to judge yet.
  if (!vendor || run.status === "approval" || run.status === "authorization" || run.status === "passed") return null;
  const name = sellers.find((s) => s.id === vendor.id)?.name;
  const done = vendor.history.some((event) => event.ref === runId);
  return (
    <div className="card no-nft">
      <span className="tile-text">No NFT for this order.</span>
      <span className={`status-pill ${TIERS[vendor.tier].tone}`}>{TIERS[vendor.tier].label}</span>
      {done ? <span className="tile-text muted">You demoted {name}.</span>
        : <button className="btn secondary sm" disabled={orders.busy === runId || vendor.tier === 0} onClick={() => orders.onDemote(vendor.id, runId)}>
            <TrendingDown size={13} /> Demote {name}
          </button>}
    </div>
  );
}

/** What happened behind a reply: recorded A2A messages and the crew's own assessments, each folded by default. */
function Activity({ run }: { run: TaskProgress }) {
  const exchanges = run.conversation ?? [];
  const notes = run.notes ?? [];
  if (!exchanges.length && !notes.length) return null;
  return (
    <div className="activity">
      {exchanges.length > 0 && <Negotiation exchanges={exchanges} />}
      {notes.length > 0 && <Assessments notes={notes} />}
    </div>
  );
}

function Negotiation({ exchanges }: { exchanges: Exchange[] }) {
  // One lane per seller, in the order the Negotiator contacted them.
  const lanes = new Map<string, Exchange[]>();
  for (const turn of exchanges) {
    const seller = turn.from === "Negotiator" ? turn.to : turn.from;
    lanes.set(seller, [...(lanes.get(seller) ?? []), turn]);
  }
  const faces = ["negotiator", ...[...lanes.keys()].map(participant)].filter((id): id is MascotId => !!id);
  return (
    <details className="activity-item">
      <summary>
        <ChevronDown size={14} className="disclosure-chev" aria-hidden />
        <FaceStack ids={faces} size={18} />
        <span className="activity-title">A2A negotiation</span>
        <span className="activity-meta">{lanes.size} {lanes.size === 1 ? "seller" : "sellers"} · {exchanges.length} messages</span>
      </summary>
      <div className="activity-body">
        {[...lanes].map(([seller, turns]) => {
          const id = participant(seller);
          const last = turns.findLast(turn => turn.from === seller && turn.amount)?.amount;
          return (
            <section key={seller} className="lane" aria-label={`Messages with ${seller}`}>
              <header className="lane-head">
                {id && <AgentAvatar id={id} size={20} />}
                <span className="lane-name">{seller}</span>
                {last && <span className="lane-offer">Last offer <b className="amt">{formatUsdc(last)}</b></span>}
              </header>
              <ol className="lane-msgs">
                {turns.map(turn => {
                  const from = participant(turn.from);
                  return (
                    <li key={turn.id} className="lane-msg" data-side={turn.from === "Negotiator" ? "buyer" : "seller"}>
                      {from && <AgentAvatar id={from} size={18} />}
                      <div className="lane-text">
                        <div className="thread-who">{turn.from} <span>→ {turn.to}</span></div>
                        <div className="thread-text">{turn.reason}</div>
                      </div>
                      {turn.amount && <span className="amt">{formatUsdc(turn.amount)}</span>}
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </details>
  );
}

function Assessments({ notes }: { notes: AgentNote[] }) {
  return (
    <details className="activity-item">
      <summary>
        <ChevronDown size={14} className="disclosure-chev" aria-hidden />
        <FaceStack ids={notes.map((n) => agentId(n.agent))} size={18} />
        <span className="activity-title">Crew assessments</span>
        <span className="activity-meta">{notes.length} {notes.length === 1 ? "note" : "notes"}</span>
      </summary>
      <div className="activity-body">
        {notes.map((n) => (
          <div key={n.agent} className="thread-msg">
            <AgentAvatar id={agentId(n.agent)} size={20} />
            <div>
              <div className="thread-who">{n.agent} <span>→ Sentinel</span></div>
              <div className="thread-text">{n.text}</div>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
