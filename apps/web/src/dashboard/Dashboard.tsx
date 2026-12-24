"use client";

import { discoverWallets } from "../wallets";
import { useWalletSession } from "./WalletSession";
import { PanelLeft, PanelRight, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AgentAvatar, FaceStack } from "./Avatar";
import { api, call, ApiError, shortWallet, type TaskDetail, type TaskInput, type TaskSummary, type Receipt, type ReceiptAction, type VendorRecord } from "./api";
import { Composer } from "./Composer";
import { RightPanel, type PanelMode } from "./RightPanel";
import { Sidebar, type View } from "./Sidebar";
import { ReceiptsView } from "./ReceiptsView";
import { VendorsView } from "./VendorsView";
import { useThemePref } from "./theme";
import { Transcript } from "./Transcript";

// Slack can change a task at any time, so the dashboard polls: quickly while a run is moving, slowly otherwise.
const FAST = 2_500;
const SLOW = 10_000;

function isBusy(detail: TaskDetail | undefined, awaiting: boolean) {
  if (!detail) return false;
  return awaiting || Object.values(detail.runs).some((r) => r.status === "working" || r.status === "approval" || r.status === "authorization");
}

/** A dashboard message is answered once anything from Sentinel lands after it. */
function isAwaiting(detail: TaskDetail | undefined, sentAt: number | null) {
  if (!detail || sentAt === null || Date.now() - sentAt > 90_000) return false;
  return !detail.log.some((e) => e.at >= sentAt && (e.kind === "bot" || e.kind === "run"));
}

export function Dashboard({ account, startWithForm, targetTask, targetVendor }: {
  account: string; startWithForm: boolean; targetTask?: string; targetVendor?: string;
}) {
  const [theme, setTheme] = useThemePref();
  const [owner, setOwner] = useWalletSession();
  useEffect(() => {
    if (owner) return;
    let active = true;
    const stop = discoverWallets(window, options => {
      void Promise.all(options.map(async option => {
        const [address] = await option.provider.request({ method: "eth_accounts" }).catch(() => []);
        return address?.toLowerCase() === account.toLowerCase() ? { ...option, account } : undefined;
      })).then(matches => {
        const match = matches.find(item => item !== undefined);
        if (active && match) setOwner(match);
      });
    });
    return () => { active = false; stop(); };
  }, [account, owner, setOwner]);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskDetail | undefined>();
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelMode | null>(startWithForm ? "create" : null);
  const [navOpen, setNavOpen] = useState(false);
  const [view, setView] = useState<View>(targetVendor ? "vendors" : "tasks");
  const [vendorId, setVendorId] = useState(targetVendor);
  const [linkToken, setLinkToken] = useState("");
  const [linkStatus, setLinkStatus] = useState("");
  const [linking, setLinking] = useState(false);
  useEffect(() => {
    const readHash = () => setLinkToken(new URLSearchParams(window.location.hash.slice(1)).get("slack") ?? "");
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  const linkSlack = async () => {
    setLinking(true);
    setLinkStatus("");
    try {
      await call("/api/account/slack", { method: "POST", body: { token: linkToken } });
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setLinkToken("");
      setToast("Slack is linked to this wallet. Refresh Sentinel Home to see your tasks.");
    } catch (error) {
      setLinkStatus(error instanceof Error ? error.message : "Could not link Slack.");
    } finally {
      setLinking(false);
    }
  };
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const panelToggle = useRef<HTMLButtonElement>(null);
  const closePanel = () => {
    setPanel(null);
    panelToggle.current?.focus();
  };
  const navToggle = useRef<HTMLButtonElement>(null);
  const closeNav = () => {
    setNavOpen(false);
    navToggle.current?.focus();
  };
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  useEffect(() => { if (!startWithForm && !targetVendor && window.innerWidth > 1180) setPanel("view"); }, [startWithForm, targetVendor]);

  const handle = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) return window.location.reload();
    setError(e instanceof Error ? e.message : "Something went wrong.");
  }, []);

  const [vendorError, setVendorError] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [loadingReceipts, setLoadingReceipts] = useState(true);
  const [loadingVendors, setLoadingVendors] = useState(true);
  const loadOrders = useCallback(async () => {
    await Promise.all([
      api.vendors().then(({ vendors }) => {
        setVendors(vendors);
        setVendorError("");
      }).catch(e => {
        setVendors([]);
        setVendorError(e.message || "Could not load vendors.");
      }).finally(() => setLoadingVendors(false)),
      api.receipts().then(({ receipts }) => {
        setReceipts(receipts);
        setReceiptError("");
      }).catch(e => setReceiptError(e.message || "Could not load receipts.")).finally(() => setLoadingReceipts(false)),
    ]);
  }, []);

  useEffect(() => {
    const reload = () => { void api.vendors(true).then(r => setVendors(r.vendors)).catch(handle); };
    window.addEventListener("sentinel-review", reload);
    return () => window.removeEventListener("sentinel-review", reload);
  }, [handle, loadOrders]);

  const loadTasks = useCallback(async () => {
    try {
      void loadOrders();
      const { tasks } = await api.tasks();
      setTasks(tasks);
      setError(null);
      setActiveId((id) => id ?? tasks.find(task => task.id === targetTask)?.id ?? tasks[0]?.id ?? null);
    } catch (e) {
      handle(e);
    } finally {
      setLoading(false);
    }
  }, [handle, loadOrders, targetTask]);

  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const runKey = useRef("");
  const loadDetail = useCallback(async (id: string) => {
    try {
      const { task } = await api.task(id);
      // Ignore a slow response for a thread the owner already left.
      if (activeIdRef.current !== id) return;
      setDetail(task);
      // The sidebar polls slowly, so copy the fresher status into it.
      const { log: _log, runs, slackUrl: _url, ...summary } = task;
      setTasks(list => list.map(t => t.id === id ? summary : t));
      // Vendors and receipts only change when a run does, so skip them on quiet polls.
      const key = id + Object.entries(runs).map(([run, r]) => run + r.status).join();
      if (key !== runKey.current) {
        runKey.current = key;
        void loadOrders();
      }
    } catch (e) {
      handle(e);
    }
  }, [handle, loadOrders]);

  useEffect(() => {
    void loadTasks();
    const timer = setInterval(() => document.visibilityState === "visible" && loadTasks(), 15_000);
    return () => clearInterval(timer);
  }, [loadTasks]);

  const awaiting = isAwaiting(detail, sentAt);
  const busy = isBusy(detail, awaiting);
  useEffect(() => {
    if (!activeId) return setDetail(undefined);
    if (detail?.id !== activeId) {
      setDetail(undefined);
      void loadDetail(activeId);
    }
    const timer = setInterval(() => document.visibilityState === "visible" && loadDetail(activeId), busy ? FAST : SLOW);
    return () => clearInterval(timer);
  }, [activeId, busy, loadDetail, detail?.id]);

  // Keep the newest message in view unless the user scrolled up to read.
  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTo({ top: el.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [detail?.log.length, detail?.runs, awaiting]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const showView = (next: View) => {
    setView(next);
    setVendorId(undefined);
    if (navOpen) closeNav();
    if (next !== "tasks") setPanel(null);
    else if (window.innerWidth > 1180) setPanel("view");
  };

  // Every order action can move a tier, so refresh both.
  const orderAction = async (key: string, action: () => Promise<unknown>) => {
    setBusyOrder(key);
    try {
      await action();
      await loadOrders();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Not saved. Try again.");
    } finally {
      setBusyOrder(null);
    }
  };
  const onReceipt = (id: string, change: ReceiptAction) => orderAction(id, () => api.receiptAction(id, change));

  const select = (id: string) => {
    if (view !== "tasks") showView("tasks");
    if (targetTask) window.history.replaceState(null, "", "/dashboard");
    setActiveId(id);
    setSentAt(null);
    if (navOpen) closeNav();
    pinned.current = true;
    if (panel === "edit" || panel === "create") setPanel("view");
  };

  const send = async (text: string) => {
    if (!activeId) return false;
    try {
      const at = Date.now();
      await api.send(activeId, text);
      setSentAt(at);
      pinned.current = true;
      await loadDetail(activeId);
      return true;
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Message not sent.");
      return false;
    }
  };

  const decide = async (runId: string, approve: boolean) => {
    if (!activeId) return;
    setDeciding(runId);
    try {
      await api.decide(activeId, runId, approve);
      setToast(approve ? "Approved. Sentinel is checking the payment." : "Rejected. No contract call was made.");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Decision not recorded.");
    } finally {
      setDeciding(null);
      await loadDetail(activeId);
    }
  };

  const create = async (input: TaskInput) => {
    const { id } = await api.create(input);
    if (startWithForm) window.history.replaceState(null, "", "/dashboard");
    await loadTasks();
    select(id);
    setPanel("view");
    setToast("Task created. Sentinel is preparing the purchase.");
  };

  const update = async (input: TaskInput) => {
    if (!activeId) return;
    await api.update(activeId, input);
    await Promise.all([loadDetail(activeId), loadTasks()]);
    setPanel("view");
    setToast("Task updated.");
  };

  const signOut = async () => {
    try {
      await api.signOut();
      window.location.assign("/");
    } catch {
      setToast("Could not sign out. Try again.");
    }
  };

  const startNew = () => {
    setVendorId(undefined);
    setView("tasks");
    setPanel("create");
    setNavOpen(false);
  };

  const expired = !!detail && detail.task.expiresAt <= Date.now();
  const active = tasks.find((t) => t.id === activeId);

  return (
    <div className="app" data-panel={panel ? "" : undefined} data-nav={navOpen || undefined}>
      <Sidebar view={view} onView={showView} tasks={tasks} loading={loading} activeId={activeId} onSelect={select} onNew={startNew} theme={theme} onTheme={setTheme} onSignOut={signOut} account={account} open={navOpen} onClose={closeNav} />
      <div className="nav-scrim" aria-hidden onClick={closeNav} />
      <main className="chat">
        <header className="chat-header">
          <button ref={navToggle} className="icon-btn nav-toggle" aria-label="Open task threads" aria-expanded={navOpen} aria-controls="task-threads" onClick={() => setNavOpen(true)}>
            <PanelLeft size={18} />
          </button>
          {view === "tasks" ? (
            <>
              <AgentAvatar id="sentinel" size={24} working={busy} />
              <h1 className="chat-title">{detail?.task.description ?? active?.task.description ?? "Sentinel"}</h1>
              <span className="tag">{detail ? (expired ? "Expired" : detail.status) : "Purchasing within your limits"}</span>
              <span className="spacer" />
              <button ref={panelToggle} className="icon-btn round" aria-label={panel ? "Hide task details" : "Show task details"} aria-pressed={!!panel} onClick={() => setPanel((p) => (p ? null : "view"))}>
                <PanelRight size={18} />
              </button>
            </>
          ) : <h1 className="chat-title">{view === "vendors" ? "Vendors" : "Receipts"}</h1>}
        </header>
        {linkToken && <section className="slack-link-banner" aria-label="Link Slack">
          <p>Link Slack to <strong>{shortWallet(account)}</strong> to receive new tasks and approvals in a private conversation.</p>
          <button type="button" className="btn primary" disabled={linking} onClick={linkSlack}>{linking ? "Linking…" : "Link Slack account"}</button>
          {linkStatus && <p role="alert">{linkStatus}</p>}
        </section>}
        {view === "tasks" ? (
          <>
            <div className="chat-scroll" ref={scroller} onScroll={(e) => {
              const el = e.currentTarget;
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
            }}>
              {error ? (
                <div className="start">
                  <div className="card notice" role="alert"><div><div className="notice-title">Dashboard unavailable</div><div className="notice-text">{error}</div></div></div>
                </div>
              ) : detail ? (
                <Transcript detail={detail} awaiting={awaiting} deciding={deciding} onDecide={decide} orders={{ receipts, vendors, busy: busyOrder, onReceipt }} />
              ) : activeId ? (
                <div className="start"><span className="shimmer">Loading the thread…</span></div>
              ) : !loading ? (
                <Start onNew={startNew} />
              ) : null}
            </div>
            <Composer
              placeholder={!detail ? "Pick or create a task first" : expired ? "This task has expired" : "Message Sentinel about this task"}
              disabled={!detail || expired}
              onSend={send}
            />
          </>
        ) : (
          <div className="chat-scroll">
            {view === "vendors" && vendorId ? <VendorsView vendors={vendors} profileId={vendorId} onBack={() => setVendorId(undefined)} /> :
              (view === "receipts" ? receiptError : vendorError) ? <div className="page"><div className="form-failure" role="alert">{view === "receipts" ? receiptError : vendorError}</div></div>
              : view === "receipts" ? loadingReceipts ? <div className="page" role="status">Loading receipts…</div> : <ReceiptsView receipts={receipts} vendors={vendors} busy={busyOrder} onAction={onReceipt} />
              : loadingVendors ? <div className="page" role="status">Loading vendors...</div>
              : <VendorsView vendors={vendors} />}
          </div>
        )}
      </main>
      {panel && <div className="panel-scrim" onClick={closePanel} />}
      {panel && (
        <RightPanel account={account} mode={panel} detail={detail} vendors={vendors} onVendor={id => { showView("vendors"); setVendorId(id); }} onVendors={() => showView("vendors")} onMode={setPanel} onCreate={create} onUpdate={update} onClose={closePanel} />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Start({ onNew }: { onNew: () => void }) {
  return (
    <div className="start">
      <div className="start-hero">
        <div className="start-avatar"><AgentAvatar id="sentinel" size={72} asleep /></div>
        <h2>Hi, I'm Sentinel.</h2>
        <p>Give me a purchasing task with a budget, a per-payment cap, and how much trust you require from vendors. I'll plan it, review quotes with my crew, and bring you only the payments that need your approval. Your mandate contract has the final say.</p>
        <div className="start-crew">
          <FaceStack ids={["sentinel", "planner", "scout", "negotiator", "guardian", "verifier"]} size={20} />
          <span>Sentinel and five specialists</span>
        </div>
      </div>
      <button className="btn primary start-cta" onClick={onNew}><Plus size={16} /> Set up a task</button>
    </div>
  );
}
