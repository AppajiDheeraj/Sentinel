"use client";

import { WalletPicker } from "../WalletPicker";
import { useWalletSession } from "./WalletSession";
import { ArrowUpRight, Link2, Loader } from "lucide-react";
import type { WalletOption } from "../wallets";
import { connect, createMandate, scan, settings, walletError } from "./chain";
import { useEffect, useId, useRef, useState } from "react";
import { api, ApiError, usdcInput, type OrderDraft, type TaskDetail, type TaskInput, type VendorRecord } from "./api";

type TextKey = Exclude<keyof TaskInput, "trustedOnly" | "creationHash" | "order">;
type Values = Record<TextKey, string> & { trustedOnly: boolean };

function initial(task?: TaskDetail["task"]): Values {
  if (!task) return { budget: "1.00", description: "", tier2Budget: "1.00", tier1Budget: "0.80", cap: "1.00", count: "1", hours: "24", mandateId: "", autoPayLimit: "", trustedOnly: false };
  return {
    budget: usdcInput(task.budget), description: task.description, cap: usdcInput(task.cap), count: String(task.count), hours: "",
    mandateId: task.mandateId ?? "", autoPayLimit: task.autoPayLimit ? usdcInput(task.autoPayLimit) : "",
    trustedOnly: !!task.trustedOnly, tier2Budget: usdcInput(task.tier2Budget ?? task.budget),
    tier1Budget: task.trustedOnly ? "0.80" : usdcInput(task.tier1Budget ?? task.budget),
  };
}

/** Create or edit a task. The server runs the same validators as the Slack setup form. */
export function TaskForm({ account, task, vendors, onSubmit, onCancel, onSeeVendors }: { account: string; task?: TaskDetail["task"]; vendors: VendorRecord[]; onSubmit: (input: TaskInput) => Promise<void>; onCancel?: () => void; onSeeVendors?: () => void }) {
  const [values, setValues] = useState(() => initial(task));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const uid = useId();
  const editing = !!task;
  const [live, setLive] = useState<boolean>();
  const [owner, setOwner] = useWalletSession();
  const [agent, setAgent] = useState<string | null>();
  const [dedicated, setDedicated] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [network, setNetwork] = useState("");
  const [hash, setHash] = useState("");
  const [created, setCreated] = useState<TaskInput>();
  useEffect(() => { settings().then(c => { setLive(c.live); setAgent(c.agent); setDedicated(c.dedicated); }).catch(e => setFailure(walletError(e))); }, []);
  const noTrusted = (values.trustedOnly || !Number(values.tier1Budget)) && vendors.length > 0 && !vendors.some((vendor) => vendor.tier === 2);

  // Sentinel reads the order when the owner leaves the field or presses the button. A reading only counts while the text it came from is still there.
  const text = values.description.trim();
  const [reading, setReading] = useState<{ text: string; draft?: OrderDraft; problem?: string }>();
  const [asking, setAsking] = useState("");
  const latest = useRef("");
  const current = reading?.text === text ? reading : undefined;
  const readOrder = async (words: string) => {
    if (latest.current === words) return;
    latest.current = words;
    setAsking(words);
    const result = await api.readOrder(words).then(draft => ({ draft, problem: undefined }), error => ({ draft: undefined,
      problem: error instanceof ApiError ? error.errors?.description ?? error.message : "Could not reach Sentinel. Check your connection and try again." }));
    // Ignore an answer about text the owner has already changed.
    if (latest.current !== words) return;
    latest.current = "";
    setAsking("");
    setReading({ text: words, ...result });
    if (live === false && result.draft?.autoPayLimit) setValues(v => v.autoPayLimit ? v : { ...v, autoPayLimit: result.draft.autoPayLimit! });
  };
  const unread = !editing && !created && !current?.draft;

  const set = (key: TextKey) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));

  // The wallet used to sign in is reused silently. It is only requested again when the browser forgot it.
  const save = async (signer = owner) => {
    setSaving(true);
    setErrors({});
    setFailure(null);
    try {
      if (editing) {
        const { budget, ...legacy } = values;
        await onSubmit(legacy);
      } else {
        const order = { ...values, order: current?.draft?.order };
        const input = created ?? (live ? await createMandate(order, signer!.account, signer!.provider, setHash) : order);
        if (live) setCreated(input);
        await onSubmit(input);
      }
    } catch (error) {
      if (error instanceof ApiError && error.errors) setErrors(error.errors);
      else setFailure(walletError(error));
    } finally {
      setSaving(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Never create a task from an order the owner has not seen.
    if (unread) return void readOrder(text);
    if (live && !editing && !created && !owner) return setChoosing(true);
    void save();
  };
  const reconnect = async (option: WalletOption) => {
    setChoosing(false);
    setConnecting(true);
    setNetwork("");
    setFailure(null);
    try {
      const connected = await connect(option.provider, setNetwork);
      if (connected.account.toLowerCase() !== account.toLowerCase()) throw new Error("Select the wallet you used to sign in to Sentinel.");
      const signer = { ...option, account };
      setOwner(signer);
      setConnecting(false);
      await save(signer);
    } catch (e) {
      setFailure(walletError(e));
    } finally {
      setConnecting(false);
    }
  };
  const eligible = vendors.filter(v => v.tier === 2 || (v.tier === 1 && !values.trustedOnly && Number(values.tier1Budget) > 0));

  const field = (key: TextKey, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input disabled={saving || !!created} value={values[key]} onChange={set(key)} aria-invalid={!!errors[key] || undefined} aria-describedby={errors[key] || hint ? `${uid}-${key}` : undefined} {...props} />
      {errors[key] ? <span className="field-error" id={`${uid}-${key}`}>{errors[key]}</span> : hint && <span className="field-hint" id={`${uid}-${key}`}>{hint}</span>}
    </label>
  );

  return (
    <form className="task-form" onSubmit={submit} noValidate>
      {!editing && <>
        {live && (agent ? <p className="field-hint">Agent wallet <span className="mono">{agent.slice(0, 8)}…{agent.slice(-4)}</span> · <a href="/wallet">Manage</a>{dedicated && <><br />If it is low on gas, your wallet will ask to send it a little Base Sepolia ETH.</>}</p>
          : <a href="/wallet">Set up an agent wallet to create a live task</a>)}
        {choosing && <WalletPicker onCancel={() => setChoosing(false)} onSelect={reconnect} />}
        {connecting && <span role="status" className="field-hint">{network || "Check your wallet."}</span>}
        {hash && <a className="tile-link" href={scan + hash} target="_blank" rel="noreferrer"><Link2 size={13} aria-hidden />View transaction on BaseScan</a>}
        {onSeeVendors && <button type="button" className="see-vendors" onClick={onSeeVendors}>
          <span>{eligible.length ? `${eligible.length} ${eligible.length === 1 ? "vendor" : "vendors"} eligible` : "No eligible vendors yet"}</span>
          <span className="see-vendors-link">See vendors <ArrowUpRight size={14} aria-hidden /></span>
        </button>}
        {field("budget", "Total budget (USDC)", { inputMode: "decimal" })}
      </>}
      {field("description", editing ? "Task name" : "What do you need?", { maxLength: 150, placeholder: "10 wireless mice by Friday", required: true, autoFocus: !editing, onBlur: () => { if (!editing && !created && text && !current) void readOrder(text); } }, editing ? undefined : "Use your own words. You can also ask for price data on an item.")}
      {!editing && <div className="order" role="status" aria-live="polite">
        {asking && asking === text ? <p className="field-hint shimmer">Reading your order…</p>
          : current?.problem ? <p className="field-error">{current.problem}</p>
          : current?.draft && <OrderCard draft={current.draft} vendors={vendors} />}
      </div>}
      <label className="check">
        <input disabled={saving || !!created} type="checkbox" checked={!values.trustedOnly} onChange={(e) => setValues((v) => ({ ...v, trustedOnly: !e.target.checked }))} />
        Also buy from Tier 1 vendors
      </label>
      {(noTrusted || errors.trustedOnly) && <span className="field-error" role="alert">{errors.trustedOnly ?? "No vendor is Tier 2 yet. Vendors earn it from good reviews, so tick Tier 1 for now."}</span>}
      <div className="field-row">
        {field("tier2Budget", "Tier 2 cap (USDC)", { inputMode: "decimal", required: true })}
        {!values.trustedOnly && field("tier1Budget", "Tier 1 cap (0 disables)", { inputMode: "decimal", required: true })}
      </div>
      <span className="field-hint">{values.trustedOnly ? "Only trusted vendors can receive an order." : "Tier 2 vendors are preferred. Tier 1 is unproven, so consider a lower cap. Tier 0 never receives an order."}</span>
      {editing && field("cap", "Max per payment", { inputMode: "decimal", required: true })}
      <div className="field-row">
        {field("count", "Allowed payments", { inputMode: "numeric", required: true })}
        {field("hours", editing ? "Reset duration (hours)" : "Active for (hours)", { inputMode: "numeric", required: !editing, placeholder: editing ? "Keep" : undefined })}
      </div>
      {field("autoPayLimit", "Automatic payment limit (USDC)", { inputMode: "decimal", placeholder: "Optional" }, live ? "Leave blank to review each payment. Otherwise eligible offers up to this amount pay automatically." : "Eligible offers up to this amount are simulated without asking you.")}
      {!live && field("mandateId", "Testnet mandate ID", { inputMode: "numeric", placeholder: "Optional" }, "Uses the server default when blank. The contract enforces the on-chain mandate either way.")}

      {failure && <div className="form-failure" role="alert">{failure}</div>}
      <div className="form-actions">
        <button className="btn primary" type="submit" disabled={saving || connecting || (unread && (!text || asking === text)) || noTrusted || live === undefined || (!editing && (!vendors.length || (live && !agent)))}>
          {(saving || connecting) && <Loader size={14} className="spin" />} {editing ? "Save changes" : created ? "Retry saving task" : unread ? "Check order" : live ? "Create task on-chain" : "Create task (simulation)"}
        </button>
        {onCancel && <button className="btn ghost" type="button" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="form-note">{editing ? "Saving updates the Slack task card too." : "Sentinel starts negotiation with eligible vendors. Linked Slack accounts also get a private task thread."}</p>
    </form>
  );
}

/** The order as Sentinel understood it, before anything is created. */
function OrderCard({ draft: { order, title }, vendors }: { draft: OrderDraft; vendors: VendorRecord[] }) {
  // Vendors can name the same item differently, so show each name once with who uses it.
  const names = new Map<string, string[]>();
  for (const match of order.matches) {
    const vendor = vendors.find(entry => entry.wallet.toLowerCase() === match.wallet)?.name;
    names.set(match.name, [...(names.get(match.name) ?? []), ...(vendor ? [vendor] : [])]);
  }
  return (
    <section className="order-card" aria-label="Your order">
      <h3>{title}</h3>
      <ul>{[...names].map(([name, sellers]) => <li key={name}><span>{name}</span><span>{sellers.join(", ")}</span></li>)}</ul>
      <p className="field-hint">{order.kind === "report" ? "Sentinel buys one report on what these vendors charge." : "This becomes the task name. Not right? Edit the text above."}</p>
    </section>
  );
}
