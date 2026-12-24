"use client";

import { ListTodo, LogOut, Monitor, ReceiptText, Store, Moon, Search, SquarePen, Sun, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgentAvatar } from "./Avatar";
import { shortWallet, type TaskSummary } from "./api";
import type { ThemePref } from "./theme";

const STATUS_DOT: Record<string, string> = {
  "Approval needed": "warn", "Needs attention": "warn", "Review in progress": "accent",
  "Simulation passed": "success", "Plan ready": "success", "Simulation rejected": "danger", "Outside task limits": "danger",
};

function when(at: number) {
  const date = new Date(at);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export type View = "tasks" | "vendors" | "receipts";

export function Sidebar({ view, onView, tasks, loading, activeId, onSelect, onNew, theme, onTheme, onSignOut, account, open, onClose }: {
  view: View;
  onView: (view: View) => void;
  tasks: TaskSummary[];
  loading: boolean;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  onSignOut: () => void;
  account: string;
  open: boolean;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) close.current?.focus();
  }, [open]);
  const shown = tasks.filter((t) => t.task.description.toLowerCase().includes(q.toLowerCase()));
  return (
    <aside id="task-threads" className="sidebar" aria-label="Task threads" onKeyDown={event => {
      if (open && event.key === "Escape") onClose();
    }}>
      <div className="sidebar-top">
        <label className="search">
          <Search size={16} />
          <input placeholder="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks" />
        </label>
        <button className="icon-btn round" aria-label="New task" title="New task" onClick={onNew}>
          <SquarePen size={17} />
        </button>
      </div>
      {open && <button ref={close} type="button" className="icon-btn nav-close" aria-label="Close task threads" onClick={onClose}>
        <X size={18} />
      </button>}
      <div className="side-nav">
        {([["tasks", "Tasks", ListTodo], ["vendors", "Vendors", Store], ["receipts", "Receipts", ReceiptText]] as const).map(([id, label, Icon]) => (
          <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => onView(id)}><Icon size={16} aria-hidden /> {label}</button>
        ))}
      </div>
      <div className="sidebar-section">Task threads</div>
      <nav className="session-list">
        {loading && tasks.length === 0 && <div className="session-empty"><span className="shimmer">Loading tasks…</span></div>}
        {!loading && shown.length === 0 && (
          <div className="session-empty">{tasks.length ? "No matches" : "Your first purchasing task will appear here."}</div>
        )}
        {shown.map((t) => {
          const expired = t.task.expiresAt <= Date.now();
          const dot = expired ? undefined : STATUS_DOT[t.status];
          return (
            <button key={t.id} className="session" aria-current={(view === "tasks" && t.id === activeId) || undefined} onClick={() => onSelect(t.id)}>
              <AgentAvatar id="sentinel" size={36} asleep={expired} />
              <span className="session-main">
                <span className="session-top">
                  <span className="session-title">{t.task.description}</span>
                  <span className="session-time">{when(t.updatedAt)}</span>
                </span>
                <span className="session-bottom">
                  <span className="session-preview">{expired ? "Expired" : t.preview}</span>
                  {dot && <span className={`dot ${dot}`} aria-label={t.status} />}
                </span>
              </span>
            </button>
          );
        })}
      </nav>
      <div className="sidebar-foot">
        <span className="foot-links">
          <span className="sidebar-account mono" title={account}>{shortWallet(account)}</span>
          <a className="icon-btn" href="/wallet" aria-label="Agent wallet and Slack" title="Agent wallet and Slack"><Wallet size={16} /></a>
          <button className="icon-btn" aria-label="Sign out" title="Sign out" onClick={onSignOut}><LogOut size={16} /></button>
        </span>
        <div className="segmented" role="radiogroup" aria-label="Theme">
          {([["system", <Monitor size={14} key="m" />], ["light", <Sun size={14} key="s" />], ["dark", <Moon size={14} key="d" />]] as const).map(([v, icon]) => (
            <button key={v} role="radio" aria-checked={theme === v} aria-label={`${v} theme`} onClick={() => onTheme(v)}>
              {icon}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
