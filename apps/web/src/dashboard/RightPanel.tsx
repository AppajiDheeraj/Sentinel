"use client";

import { BadgeCheck, ChevronsRight, ExternalLink, Pencil } from "lucide-react";
import { AgentAvatar } from "./Avatar";
import { formatUsdc, shortWallet, type TaskDetail, type TaskInput } from "./api";
import { CREW, type AgentId } from "./crew";
import { TaskForm } from "./TaskForm";

export type PanelMode = "view" | "edit" | "create";

const CREW_IDS: AgentId[] = ["planner", "scout", "negotiator", "guardian", "verifier"];

function presence(detail?: TaskDetail): [string, string] {
  if (!detail) return ["muted", "Ready for a task"];
  if (detail.task.expiresAt <= Date.now()) return ["muted", "Task expired"];
  const latest = Object.values(detail.runs).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
  if (latest?.status === "working") return ["accent", "Working"];
  if (latest?.status === "approval") return ["warn", "Waiting for you"];
  return ["success", "Online"];
}

function busyAgents(detail?: TaskDetail): AgentId[] {
  const latest = detail && Object.values(detail.runs).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
  if (latest?.status !== "working") return [];
  return latest.quote ? ["negotiator", "guardian"] : ["planner", "scout"];
}

export function RightPanel({ mode, detail, onMode, onCreate, onUpdate, onClose }: {
  mode: PanelMode;
  detail?: TaskDetail;
  onMode: (mode: PanelMode) => void;
  onCreate: (input: TaskInput) => Promise<void>;
  onUpdate: (input: TaskInput) => Promise<void>;
  onClose: () => void;
}) {
  const [dot, label] = presence(detail);
  const busy = busyAgents(detail);
  const task = detail?.task;
  return (
    <aside className="panel" aria-label="Task details">
      <div className="panel-top">
        <button className="icon-btn" aria-label="Close panel" onClick={onClose}><ChevronsRight size={18} /></button>
      </div>
      <div className="panel-hero">
        <AgentAvatar id="sentinel" size={72} working={busy.length > 0} asleep={!detail || dot === "muted"} />
        <div className="panel-name">Sentinel</div>
        <div className="presence"><span className={`dot ${dot}`} /> {label}</div>
      </div>

      {mode === "create" || (mode === "edit" && task) ? (
        <>
          <div className="panel-section">{mode === "create" ? "New task" : "Edit task"}</div>
          <div className="panel-form">
            <TaskForm key={mode + (detail?.id ?? "")} task={mode === "edit" ? task : undefined} onSubmit={mode === "create" ? onCreate : onUpdate}
              onCancel={mode === "edit" || detail ? () => onMode("view") : undefined} />
          </div>
        </>
      ) : task ? (
        <>
          <div className="panel-section panel-section-row">
            Task
            <button className="btn ghost sm" onClick={() => onMode("edit")}><Pencil size={13} /> Edit</button>
          </div>
          <div className="panel-group">
            <p className="task-description">{task.description}</p>
            <dl className="facts">
              <div><dt>Total budget</dt><dd>{formatUsdc(task.budget)}</dd></div>
              <div><dt>Max per payment</dt><dd>{formatUsdc(task.cap)}</dd></div>
              <div><dt>Allowed payments</dt><dd>{task.count}</dd></div>
              <div><dt>Active until</dt><dd>{new Date(task.expiresAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</dd></div>
              <div><dt>Mandate ID</dt><dd>{task.mandateId || "Server default"}</dd></div>
            </dl>
          </div>

          <div className="panel-section panel-section-row">
            Verified vendors <span className="tag">{task.vendors.length}</span>
          </div>
          <div className="panel-group">
            {task.vendors.map((v) => (
              <div key={v.wallet} className="vendor-row">
                <BadgeCheck size={18} className="verified" />
                <div className="vendor-main">
                  <div className="vendor-name">{v.name}</div>
                  <div className="vendor-wallet mono" title={v.wallet}>{shortWallet(v.wallet)}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="panel-section">Crew</div>
          <div className="panel-group">
            {CREW_IDS.map((id) => {
              const working = busy.includes(id);
              return (
                <div key={id} className="crew-row">
                  <AgentAvatar id={id} size={32} working={working} />
                  <div className="crew-main">
                    <div className="crew-name">{CREW[id].name} <span className="tag">{CREW[id].role}</span></div>
                    <div className="crew-blurb">{CREW[id].blurb}</div>
                  </div>
                  <span className={`crew-state ${working ? "busy" : ""}`}>{working ? "Working" : "Idle"}</span>
                </div>
              );
            })}
          </div>
          <a className="btn secondary panel-link" href={detail.slackUrl} target="_blank" rel="noreferrer">
            Open thread in Slack <ExternalLink size={14} />
          </a>
        </>
      ) : (
        <div className="panel-empty">Pick a task thread, or create one.</div>
      )}
    </aside>
  );
}
