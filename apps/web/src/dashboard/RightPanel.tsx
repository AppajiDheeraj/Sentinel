"use client";

import { sellerIdOf } from "@sentinel/engine/sellers";
import { useEffect, useRef } from "react";
import { ChevronsRight, ExternalLink, Pencil } from "lucide-react";
import { AgentAvatar } from "./Avatar";
import { formatUsdc, shortWallet, type TaskDetail, type TaskInput, type VendorRecord } from "./api";
import { TIERS } from "@sentinel/engine/trust";
import { CREW, vendorMascot, type AgentId } from "./crew";
import { TaskForm } from "./TaskForm";
import { RefundPanel } from "./RefundPanel";

export type PanelMode = "view" | "edit" | "create";

const CREW_IDS = Object.keys(CREW) as AgentId[];

function presence(detail?: TaskDetail): [string, string] {
  if (!detail) return ["muted", "Ready for a task"];
  if (detail.task.expiresAt <= Date.now()) return ["muted", "Task expired"];
  const latest = Object.values(detail.runs).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
  if (latest?.status === "working") return ["accent", "Working"];
  if (latest?.status === "approval") return ["warn", "Waiting for you"];
  return ["muted", "Ready for a request"];
}

function busyAgents(detail?: TaskDetail): AgentId[] {
  const latest = detail && Object.values(detail.runs).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
  if (latest?.status !== "working") return [];
  return latest.quote ? ["negotiator", "guardian"] : ["planner", "scout"];
}

export function RightPanel({ account, mode, detail, vendors, onMode, onCreate, onUpdate, onClose, onVendor, onVendors }: {
  account: string;
  mode: PanelMode;
  detail?: TaskDetail;
  vendors: VendorRecord[];
  onMode: (mode: PanelMode) => void;
  onCreate: (input: TaskInput) => Promise<void>;
  onUpdate: (input: TaskInput) => Promise<void>;
  onClose: () => void;
  onVendor: (id: string) => void;
  onVendors: () => void;
}) {
  const [dot, label] = presence(detail);
  const busy = busyAgents(detail);
  const task = detail?.task;
  // Vendors that list the item. Tasks without an order show everyone they may buy from. Current records carry the tier.
  const selling = task?.order?.matches.map(match => sellerIdOf(match.wallet));
  const taskVendors = (task?.vendors ?? []).map(({ name, wallet }) => ({ id: sellerIdOf(wallet), name, wallet: wallet as string }))
    .filter(vendor => !selling || selling.includes(vendor.id));
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 1180px)").matches) closeButton.current?.focus();
  }, []);
  return (
    <aside className="panel" aria-label="Task details" onKeyDown={(event) => {
      if (event.key === "Escape" && !event.currentTarget.querySelector("dialog[open]")) onClose();
    }}>
      <div className="panel-top">
        <button ref={closeButton} className="icon-btn" aria-label="Close panel" onClick={onClose}><ChevronsRight size={18} /></button>
      </div>
      <div className="panel-hero">
        <AgentAvatar id="sentinel" size={72} working={busy.length > 0} asleep={!detail || dot === "muted"} />
        <div className="panel-name">Task details</div>
        <div className="presence"><span className={`dot ${dot}`} /> {detail?.status ?? label}</div>
      </div>

      {mode === "create" || (mode === "edit" && task) ? (
        <>
          <div className="panel-section">{mode === "create" ? "New task" : "Edit task"}</div>
          <div className="panel-form">
            <TaskForm account={account} key={mode + (detail?.id ?? "")} vendors={vendors} task={mode === "edit" ? task : undefined} onSubmit={mode === "create" ? onCreate : onUpdate}
              onCancel={mode === "edit" || detail ? () => onMode("view") : undefined} onSeeVendors={mode === "create" ? onVendors : undefined} />
          </div>
        </>
      ) : task ? (
        <>
          <div className="panel-section panel-section-row">
            Task
            {!task.tierCaps && <button className="btn ghost sm" onClick={() => onMode("edit")}><Pencil size={13} /> Edit</button>}
          </div>
          <div className="panel-group">
            <p className="task-description">{task.description}</p>
            {task.request && <p className="field-hint task-request">You wrote: {task.request}</p>}
            <dl className="facts">
              <div><dt>Vendors allowed</dt><dd>{task.trustedOnly ? "Tier 2 only" : "Tier 2 and Tier 1"}</dd></div>
              <div><dt>Tier 2 limit</dt><dd>{formatUsdc(task.tier2Budget ?? task.budget)}</dd></div>
              {!task.trustedOnly && <div><dt>Tier 1 limit</dt><dd>{formatUsdc(task.tier1Budget ?? task.budget)}</dd></div>}
              <div><dt>Total budget</dt><dd>{formatUsdc(task.budget)}</dd></div>
              <div><dt>Maximum per payment</dt><dd>{formatUsdc(task.cap)}</dd></div>
              {task.creationHash && <a href={"https://sepolia.basescan.org/tx/" + task.creationHash}>Creation on BaseScan</a>}
              <div><dt>Allowed payments</dt><dd>{task.count}</dd></div>
              <div><dt>Active until</dt><dd>{new Date(task.expiresAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</dd></div>
              <div><dt>Automatic limit</dt><dd>{task.autoPayLimit ? formatUsdc(task.autoPayLimit) : "Manual review"}</dd></div>
              <div><dt>Mandate ID</dt><dd>{task.mandateId || "Server default"}</dd></div>
            </dl>
            {task.buyer && task.mandateId && <RefundPanel key={task.mandateId} id={task.mandateId} buyer={task.buyer} />}
          </div>

          <div className="panel-section panel-section-row">
            Vendors <span className="tag">{taskVendors.length}</span>
          </div>
          <ul className="panel-group vendor-list">
            {taskVendors.map(seller => <SellerAgent key={seller.id} seller={seller} onOpen={() => onVendor(seller.id)} current={vendors.find(v => v.id === seller.id)} />)}
          </ul>
          {detail.slackUrl && <a className="btn secondary panel-link" href={detail.slackUrl} target="_blank" rel="noreferrer">
            Open thread in Slack <ExternalLink size={14} />
          </a>}
        </>
      ) : (
        <div className="panel-empty">Pick a task thread, or create one.</div>
      )}
      {mode === "view" && (
        <section className="crew-section" aria-labelledby="crew-heading">
          <h2 id="crew-heading" className="panel-section">Crew</h2>
          <ul className="panel-group crew-list">
            {CREW_IDS.map((id) => (
              <li key={id} className="crew-row" data-consulting={busy.includes(id) || undefined}>
                <span className="crew-avatar"><AgentAvatar id={id} size={26} working={busy.includes(id)} /></span>
                <div className="crew-main">
                  <div className="crew-name">{CREW[id].name} <span className="crew-role">{busy.includes(id) ? "Consulting" : CREW[id].role}</span></div>
                  <div className="crew-blurb">{CREW[id].blurb}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

/** A vendor and its A2A seller agent: mascot, trust tier, wallet, and Agent Card. */
function SellerAgent({ seller, current, onOpen }: { seller: { id: string; name: string; wallet: string }; current?: VendorRecord; onOpen: () => void }) {
  return (
    <li className="vendor-row seller-agent">
      <span className="vendor-tile"><AgentAvatar id={vendorMascot(seller.id, seller.name)} size={28} /></span>
      <div className="vendor-main">
        <div className="vendor-name"><a href={`/dashboard?vendor=${seller.id}`} onClick={event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpen();
        }}>{seller.name}</a> {current && <span className={`status-pill ${TIERS[current.tier].tone}`}>{TIERS[current.tier].label}</span>}</div>
        <div className="vendor-wallet" title={seller.wallet}>Wallet · <span className="mono">{shortWallet(seller.wallet)}</span></div>
        <div className="seller-meta">
          <span className="seller-proto">A2A 1.0 · JSON-RPC</span>
          {current && <a href={current.agentCard} target="_blank" rel="noreferrer"
            aria-label={`${seller.name} Agent Card (opens in a new tab)`}>
            Agent Card <ExternalLink size={11} aria-hidden />
          </a>}
        </div>
      </div>
    </li>
  );
}
