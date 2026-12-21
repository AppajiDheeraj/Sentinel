"use client";

import { ArrowRightLeft, Check, ChevronDown, CircleSlash, Clock, Loader, ShieldCheck, ShieldX, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { AgentNote, TaskProgress } from "@sentinel/engine/slack";
import { AgentAvatar, FaceStack } from "./Avatar";
import { formatUsdc, shortWallet, type TaskDetail } from "./api";
import { agentId, CREW } from "./crew";
import { Inline } from "./inline";

type Entry = TaskDetail["log"][number];
type Props = { detail: TaskDetail; awaiting: boolean; deciding: string | null; onDecide: (runId: string, approve: boolean) => void };

const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDay = (t: number) => {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? "Today" : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
};

export function Transcript({ detail, awaiting, deciding, onDecide }: Props) {
  const { log } = detail;
  return (
    <div className="transcript" aria-live="polite">
      {log.length > 0 && <div className="time-sep">{fmtDay(log[0].at)} {fmtTime(log[0].at)}</div>}
      {log.map((entry, i) => {
        const next = log[i + 1];
        const lastOfRun = !(next && (next.kind === "bot" || next.kind === "run")) && !(awaiting && !next);
        return <Row key={entry.id} entry={entry} detail={detail} showAvatar={lastOfRun} deciding={deciding} onDecide={onDecide} />;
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

function Row({ entry, detail, showAvatar, deciding, onDecide }: { entry: Entry; detail: TaskDetail; showAvatar: boolean } & Pick<Props, "deciding" | "onDecide">) {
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
      return <PaymentCard run={run} detail={detail} runId={entry.id} deciding={deciding === entry.id} onDecide={onDecide} />;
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

/** One unified Sentinel reply. The crew's individual notes stay folded underneath it. */
function Notes({ notes }: { notes: AgentNote[] }) {
  const [open, setOpen] = useState(false);
  if (!notes.length) return null;
  const ids = notes.map((n) => agentId(n.agent));
  const names = notes.map((n) => n.agent);
  const label = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return (
    <div className="delegation notes" data-open={open || undefined}>
      <button className="event delegation-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="event-text">Consulted</span>
        <FaceStack ids={ids} size={18} />
        <strong>{label}</strong>
        <ChevronDown size={14} className="disclosure-chev" />
      </button>
      {open && (
        <div className="thread">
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
      )}
    </div>
  );
}

function PlanReply({ run, showAvatar }: { run: TaskProgress; showAvatar: boolean }) {
  const planner = run.notes?.find((n) => n.agent === "Planner")?.text;
  const text = run.status === "plan" && planner ? planner : run.summary ?? run.detail;
  return (
    <>
      <BotBubble text={text} showAvatar={showAvatar && !run.notes?.length} />
      {run.notes && <Notes notes={run.notes} />}
    </>
  );
}

const PILL: Record<string, { tone: string; label: string; icon: React.ReactNode }> = {
  approval: { tone: "warn", label: "Approval needed", icon: <Loader size={13} className="spin" /> },
  passed: { tone: "success", label: "Contract accepted", icon: <ShieldCheck size={13} /> },
  rejected: { tone: "danger", label: "Contract refused", icon: <ShieldX size={13} /> },
  outside: { tone: "danger", label: "Outside task limits", icon: <TriangleAlert size={13} /> },
  declined: { tone: "neutral", label: "You rejected it", icon: <CircleSlash size={13} /> },
  expired: { tone: "neutral", label: "Expired", icon: <Clock size={13} /> },
  unavailable: { tone: "warn", label: "Unavailable", icon: <TriangleAlert size={13} /> },
};

function PaymentCard({ run, detail, runId, deciding, onDecide }: { run: TaskProgress; detail: TaskDetail; runId: string; deciding: boolean; onDecide: Props["onDecide"] }) {
  const [open, setOpen] = useState(true);
  const quote = run.quote!;
  const { task } = detail;
  const vendor = task.vendors.find((v) => v.wallet.toLowerCase() === quote.payee.toLowerCase());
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
              <div className="approval-title">{pending ? `Approve ${formatUsdc(quote.amount)}?` : `${formatUsdc(quote.amount)} to ${vendor?.name ?? "an unlisted wallet"}`}</div>
              <span className={`status-pill ${pill.tone}`}>{pill.icon} {pill.label}</span>
            </div>
            <div className="approval-sub"><Inline text={summary} /></div>
            <button className="disclosure" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              <ChevronDown size={14} className="disclosure-chev" /> {open ? "Hide the breakdown" : "Show the breakdown"}
            </button>
            {open && (
              <div className="breakdown">
                <div className="breakdown-row"><span>Vendor</span><span>{vendor ? <><Check size={12} className="verified" /> {vendor.name}</> : "Not on the approved list"}</span></div>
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
        {run.notes && <Notes notes={run.notes} />}
      </div>
    </div>
  );
}
