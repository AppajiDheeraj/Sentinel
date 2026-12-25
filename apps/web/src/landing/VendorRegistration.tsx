"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { proofMessage } from "@sentinel/engine/sellers";
import { usdc, usdcDecimal } from "@sentinel/engine/purchases";
import { TIERS } from "@sentinel/engine/trust";
import { AgentAvatar } from "../dashboard/Avatar";
import { connect, walletError } from "../dashboard/chain";
import type { AgentReading } from "../server/vendor-catalog";
import { WalletPicker } from "../WalletPicker";
import type { WalletOption } from "../wallets";
import { checkVendor, descriptionLimit, manualLimit, type CatalogItem, type VendorInput } from "../vendor-registration";

type Row = { id: number; name: string; price: string; stock: string; deliveryHours: string };
type Source = "agent" | "link" | "manual";
type TextKey = "name" | "description" | "website" | "contactName" | "contactEmail" | "agentCard" | "wallet" | "link";
type Values = Record<TextKey, string> & { source: Source; rows: Row[]; signed?: { message: string; signature: string }; deliversReceipts: boolean };
type Errors = Record<string, string>;
/** What Sentinel read from an address. It only counts while the field still holds that address. */
type Found<T> = { url: string; result: T };

const row = (id: number): Row => ({ id, name: "", price: "", stock: "", deliveryHours: "" });
const blank: Values = {
  name: "", description: "", website: "", contactName: "", contactEmail: "", agentCard: "", wallet: "", link: "",
  source: "agent", rows: [row(0)], deliversReceipts: false,
};
const format = `{
  "products": [
    { "product": "desk-lamp", "name": "Desk lamp",
      "price": "24.50", "stock": 40, "deliveryHours": 48 }
  ]
}`;
const identifier = { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

/** A signature covers one name and one wallet. It stops counting when either changes. */
const signatureFor = ({ signed, name, wallet }: Values) => signed?.message === proofMessage(name.trim(), wallet.trim()) ? signed.signature : undefined;
const toInput = ({ link, source, rows, signed, ...values }: Values) => ({
  ...values, signature: signatureFor({ link, source, rows, signed, ...values }), catalog: source === "agent" ? { source } : source === "link" ? { source, url: link } : { source, items: rows.map(({ id: _, ...item }) => item) },
}) as VendorInput;
const count = (total: number) => `${total} ${total === 1 ? "product" : "products"}`;

export function VendorRegistration() {
  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const [reference, setReference] = useState("");
  const [checking, setChecking] = useState<"agent" | "link">();
  const [agentFound, setAgentFound] = useState<Found<AgentReading>>();
  const [linkFound, setLinkFound] = useState<Found<CatalogItem[]>>();
  const [choosing, setChoosing] = useState(false);
  const [signing, setSigning] = useState("");
  const nextRow = useRef(1);
  const addRow = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const done = useRef<HTMLHeadingElement>(null);

  /** Update a field and drop its message. It is checked again when the vendor leaves the field. */
  const edit = (path: string, change: (current: Values) => Values) => {
    setValues(change);
    setErrors(({ [path]: _, ...rest }) => rest);
  };
  const check = (path: string) => {
    const message = checkVendor(toInput(values)).errors?.[path];
    if (message) setErrors(current => ({ ...current, [path]: message }));
  };
  const showErrors = (found: Errors) => {
    flushSync(() => setErrors(found));
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  };

  const agent = agentFound?.url === values.agentCard.trim() ? agentFound.result : undefined;
  const linked = linkFound?.url === values.link.trim() ? linkFound.result : undefined;

  /** Ask Sentinel to open the agent or the linked catalog, and show what it finds. */
  const look = async (kind: "agent" | "link") => {
    if (checking) return;
    const path = kind === "agent" ? "agentCard" : "catalog.url";
    const url = (kind === "agent" ? values.agentCard : values.link).trim();
    const problem = checkVendor(toInput(values)).errors?.[path];
    if (problem) return showErrors({ ...errors, [path]: problem });
    setErrors(({ [path]: _, catalog: __, ...rest }) => rest);
    setChecking(kind);
    try {
      const response = await fetch("/api/vendors/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(kind === "agent" ? { agentCard: url } : { url }) });
      const body = await response.json().catch(() => undefined);
      if (!response.ok) {
        const reason = body?.errors?.[path] ?? (response.status < 500 && body?.error) ?? "";
        return setErrors(current => ({ ...current, [path]: reason || "Sentinel could not check this address. Try again in a moment." }));
      }
      if (kind === "link") return setLinkFound({ url, result: body.items });
      const reading = body as AgentReading;
      setAgentFound({ url, result: reading });
      // Save the vendor some typing, but never replace what they wrote.
      setValues(current => ({ ...current, name: current.name || reading.agent.name, description: current.description || reading.agent.description }));
      setErrors(({ name: _, description: __, ...rest }) => rest);
    } catch {
      setErrors(current => ({ ...current, [path]: "Could not reach Sentinel. Check your connection and try again." }));
    } finally {
      setChecking(undefined);
    }
  };

  /** Tie the vendor name to the payout wallet. Buying agents check this signature before they pay. */
  const sign = async (option: WalletOption) => {
    setChoosing(false);
    setErrors(({ wallet: _, ...rest }) => rest);
    setSigning("Check your wallet.");
    try {
      const { account, wallet } = await connect(option.provider, () => {});
      const message = proofMessage(values.name.trim(), account);
      setSigning("Sign the message in your wallet.");
      const signature = await wallet.signMessage({ account, message });
      setValues(current => ({ ...current, wallet: account, signed: { message, signature } }));
    } catch (error) {
      setErrors(current => ({ ...current, wallet: walletError(error) }));
    } finally {
      setSigning("");
    }
  };
  const startSigning = () => {
    if (signing) return;
    const problem = checkVendor(toInput(values)).errors?.name;
    if (problem) showErrors({ ...errors, name: problem });
    else setChoosing(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFailure("");
    const input = toInput(values);
    const { errors: found } = checkVendor(input);
    if (found) return showErrors(found);
    setErrors({});
    setSaving(true);
    try {
      const response = await fetch("/api/vendors/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      const body = await response.json().catch(() => undefined);
      if (response.ok && body?.reference) {
        flushSync(() => setReference(body.reference));
        window.scrollTo({ top: 0 });
        done.current?.focus({ preventScroll: true });
      } else if (body?.errors) {
        showErrors(body.errors);
      } else {
        // Server faults carry internal details, so only explain the ones meant for the vendor.
        setFailure(response.status < 500 && body?.error ? body.error : "Your registration was not saved. Try again in a moment.");
      }
    } catch {
      setFailure("Could not reach Sentinel. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const described = (path: string, hint?: ReactNode) => ({
    "aria-invalid": errors[path] ? true : undefined,
    "aria-describedby": errors[path] ? `${path}-error` : hint ? `${path}-hint` : undefined,
  });
  const text = (key: TextKey, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}, hint?: ReactNode, action?: ReactNode) => {
    const path = key === "link" ? "catalog.url" : key;
    const input = <input id={path} name={path} required value={values[key]} onChange={event => edit(path, current => ({ ...current, [key]: event.target.value }))}
      onBlur={() => values[key] && check(path)} {...described(path, hint)} {...props} />;
    return (
      <Field path={path} label={label} hint={hint} error={errors[path]} optional={props.required === false}>
        {action ? <div className="reg-action">{input}{action}</div> : input}
      </Field>
    );
  };
  // Enter in an address field checks that address instead of submitting the whole form.
  const enterLooks = (kind: "agent" | "link") => (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void look(kind);
  };
  const lookup = (kind: "agent" | "link", label: string) => (
    <button type="button" className="reg-button" aria-disabled={checking ? true : undefined} onClick={() => look(kind)}>
      {checking === kind && <i className="reg-spinner" aria-hidden="true" />}{checking === kind ? "Checking…" : label}
    </button>
  );
  const cell = (item: Row, index: number, key: Exclude<keyof Row, "id">, label: string, unit?: string) => {
    const path = `catalog.items.${index}.${key}`;
    const input = <input id={path} name={path} required maxLength={key === "name" ? 120 : undefined} inputMode={unit ? key === "price" ? "decimal" : "numeric" : undefined} autoComplete="off" value={item[key]}
      onChange={event => edit(path, current => ({ ...current, rows: current.rows.map(entry => entry.id === item.id ? { ...entry, [key]: event.target.value } : entry) }))}
      onBlur={() => item[key] && check(path)} {...described(path)} />;
    return <Field path={path} label={label} error={errors[path]}>{unit ? <div className="reg-unit">{input}<span aria-hidden="true">{unit}</span></div> : input}</Field>;
  };
  // Row numbers are part of the error keys, so they no longer match once a row is gone.
  const withoutCatalog = (current: Errors) => Object.fromEntries(Object.entries(current).filter(([path]) => !path.startsWith("catalog")));
  const add = () => {
    const id = nextRow.current++;
    flushSync(() => setValues(current => ({ ...current, rows: [...current.rows, row(id)] })));
    document.getElementById(`catalog.items.${values.rows.length}.name`)?.focus();
  };
  const remove = (id: number) => {
    setErrors(withoutCatalog);
    flushSync(() => setValues(current => ({ ...current, rows: current.rows.filter(entry => entry.id !== id) })));
    addRow.current?.focus();
  };
  const option = (source: Source, label: string, about: string, children: ReactNode) => (
    <li data-open={values.source === source}>
      <label className="reg-product">
        <input type="radio" name="catalog" value={source} checked={values.source === source} aria-invalid={values.source === source && errors.catalog ? true : undefined}
          aria-describedby={`catalog-${source}-about`} onChange={() => { setValues(current => ({ ...current, source })); setErrors(withoutCatalog); }} />
        <span>{label}<small id={`catalog-${source}-about`}>{about}</small></span>
      </label>
      {/* Closed panels stay mounted so opening and closing can reverse midway. */}
      <div className="reg-fold" inert={values.source !== source}><div><div className="reg-panel">{children}</div></div></div>
    </li>
  );
  const items: PreviewItem[] = values.source === "agent" ? agent?.items ?? [] : values.source === "link" ? linked ?? []
    : values.rows.filter(entry => entry.name.trim()).map(entry => ({ name: entry.name.trim(), price: entry.price, stock: entry.stock, deliveryHours: entry.deliveryHours }));

  const agree = (key: "deliversReceipts", label: string) => (
    <div className="reg-agree">
      <label><input type="checkbox" name={key} required checked={values[key]} onChange={event => edit(key, current => ({ ...current, [key]: event.target.checked }))} {...described(key)} />{label}</label>
      <Problem path={key} error={errors[key]} />
    </div>
  );

  if (reference) return (
    <div className="reg is-done">
      <section className="reg-done">
        <h1 ref={done} tabIndex={-1}>{values.name.trim()} is in review.</h1>
        <p>Your registration is saved. Buying agents cannot find you until you are listed on-chain.</p>
        <Reference value={reference} />
        <p>Keep this reference for your records.</p>
        <Link href="/" className="button is-light">Back to Sentinel</Link>
      </section>
      <aside className="reg-side" aria-label="Your listing"><Preview values={values} items={items} /><Next /></aside>
    </div>
  );

  const problems = Object.keys(errors).length;
  return (
    <div className="reg">
      <header className="reg-head">
        <h1>Sell to agents.</h1>
        <p>Register your seller agent. Buying agents will ask it for quotes, haggle with it and pay it in USDC.</p>
      </header>

      <form ref={form} className="reg-form" onSubmit={submit} noValidate aria-label="Vendor registration">
        <fieldset disabled={saving}>
          <legend>Your agent</legend>
          {text("agentCard", "Agent Card URL", { type: "url", autoComplete: "off", placeholder: "https://example.com/.well-known/agent-card.json", onKeyDown: enterLooks("agent"), ...identifier },
            <>The public file that tells other agents how to reach yours. It must support <a href="https://a2a-protocol.org" target="_blank" rel="noreferrer">A2A 1.0</a> over JSON-RPC.</>, lookup("agent", "Check agent"))}
          <p className="reg-found" role="status">{agent && <><b>{agent.agent.name}</b> speaks A2A 1.0. {agent.problem ?? `It lists ${count(agent.items.length)}.`}</>}</p>
        </fieldset>

        <fieldset disabled={saving}>
          <legend>Your business</legend>
          {text("name", "Vendor name", { autoComplete: "organization", maxLength: 80 }, "Buyers see this name. It is stored on-chain.")}
          <Field path="description" label="Description" error={errors.description} count={`${values.description.length}/${descriptionLimit}`}>
            <textarea id="description" name="description" required rows={3} maxLength={descriptionLimit} value={values.description}
              onChange={event => edit("description", current => ({ ...current, description: event.target.value }))}
              onBlur={() => values.description && check("description")} {...described("description")} />
          </Field>
          {text("website", "Website", { type: "url", required: false, autoComplete: "url", placeholder: "https://", ...identifier })}
          <div className="reg-row">
            {text("contactName", "Contact name", { autoComplete: "name", maxLength: 80 })}
            {text("contactEmail", "Contact email", { type: "email", autoComplete: "email", ...identifier })}
          </div>
          <p className="reg-hint">Contact details stay private. They are not part of your listing.</p>
        </fieldset>

        <fieldset disabled={saving}>
          <legend>What you sell</legend>
          <ul className="reg-products">
            {option("agent", "Ask my agent", "Sentinel sends it a catalog request over A2A.",
              agent && !agent.problem ? <Listed items={agent.items} /> : <p className="reg-hint">{agent?.problem ?? "Check your agent at the top of this form to see its products here."}</p>)}
            {option("link", "Read a catalog link", "A public file or API that returns your products as JSON.", <>
              {text("link", "Catalog link", { type: "url", autoComplete: "off", placeholder: "https://example.com/catalog.json", onKeyDown: enterLooks("link"), ...identifier }, undefined, lookup("link", "Load catalog"))}
              <p className="reg-found" role="status">{linked && `Found ${count(linked.length)}.`}</p>
              {linked && <Listed items={linked} />}
            </>)}
            {option("manual", "List them here", `Type in up to ${manualLimit} products.`, <>
              {values.rows.map((item, index) => (
                <div key={item.id} className="reg-item" role="group" aria-label={item.name.trim() || `Product ${index + 1}`}>
                  <div className="reg-item-name">
                    {cell(item, index, "name", "Product")}
                    {values.rows.length > 1 && <button type="button" className="reg-remove" onClick={() => remove(item.id)}>Remove<span className="reg-hidden"> {item.name.trim() || `product ${index + 1}`}</span></button>}
                  </div>
                  <div className="reg-listing">
                    {cell(item, index, "price", "Price each", "USDC")}
                    {cell(item, index, "stock", "In stock", "units")}
                    {cell(item, index, "deliveryHours", "Delivery time", "hours")}
                  </div>
                </div>
              ))}
              {values.rows.length < manualLimit && <button ref={addRow} type="button" className="reg-button" onClick={add}>Add a product</button>}
            </>)}
          </ul>
          <Problem path="catalog" error={errors.catalog} />
          <details className="reg-format">
            <summary>What format should my catalog use?</summary>
            <p>Return this JSON from your link, or from your agent when it receives the A2A data message <code>{`{"kind":"catalog"}`}</code>. Prices are in USDC. Only <code>name</code> or <code>product</code> is required.</p>
            <pre tabIndex={0} aria-label="Example catalog">{format}</pre>
          </details>
          <p className="reg-hint">Give opening prices. Your agent does the haggling, so keep your lowest price to yourself. Buying agents read this list again as they shop, so keep it current.</p>
          <p className="reg-hint">Your agent also has to answer quotes, counters and orders. <a href="https://github.com/AppajiDheeraj/Sentinel/blob/main/docs/seller-agents.md" target="_blank" rel="noreferrer">See the messages it will receive</a>.</p>
        </fieldset>

        <fieldset disabled={saving}>
          <legend>Getting paid</legend>
          {text("wallet", "Payout wallet", { autoComplete: "off", placeholder: "0x…", maxLength: 42, className: "is-code", ...identifier },
            "Payments arrive here as USDC on Base Sepolia, a test network. Agents refuse to pay any other wallet.",
            <button type="button" className="reg-button" aria-disabled={signing ? true : undefined} onClick={startSigning}>{signing && <i className="reg-spinner" aria-hidden="true" />}{signing ? "Signing…" : signatureFor(values) ? "Sign again" : "Connect and sign"}</button>)}
          {choosing && <WalletPicker onCancel={() => setChoosing(false)} onSelect={sign} />}
          <p className="reg-found" role="status">{signing || (signatureFor(values) ? "Signed. This wallet is yours."
            : String(agent?.agent.proof?.wallet).toLowerCase() === values.wallet.trim().toLowerCase() ? "Your Agent Card already carries a signed proof for this wallet." : "")}</p>
          {/* Changing the name or wallet voids the signature, so say it before the vendor submits. */}
          {values.signed && !signatureFor(values) && !signing && <p className="reg-hint">Your name or wallet changed after you signed. Sign again.</p>}
          {agree("deliversReceipts", "My agent will mint a delivery receipt to the buyer after each paid order.")}
        </fieldset>

        <div className="reg-submit">
          <p role="alert">{failure || (problems > 0 && `Fix ${problems} ${problems === 1 ? "field" : "fields"} to register.`)}</p>
          {/* Not disabled while saving: that would drop keyboard focus. The submit handler ignores repeats. */}
          <button className="button is-accent" aria-disabled={saving || undefined}>{saving && <i className="reg-spinner" aria-hidden="true" />}{saving ? "Registering…" : "Register vendor"}</button>
        </div>
      </form>

      <aside className="reg-side" aria-label="Listing preview"><Preview values={values} items={items} busy={saving || !!checking} /><Next /></aside>
    </div>
  );
}

function Field({ path, label, hint, error, optional, count, children }: { path: string; label: string; hint?: ReactNode; error?: string; optional?: boolean; count?: string; children: ReactNode }) {
  return (
    <div className="reg-field">
      <div className="reg-label"><label htmlFor={path}>{label}{optional && <span> (optional)</span>}</label>{count && <span>{count}</span>}</div>
      {children}
      {/* The error takes the hint's place, so most messages appear without moving the form. */}
      {error ? <Problem path={path} error={error} /> : hint && <p className="reg-hint" id={`${path}-hint`}>{hint}</p>}
    </div>
  );
}

function Reference({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="reg-reference">
      <dl><dt>Your reference</dt><dd>{value}</dd></dl>
      <button type="button" onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true), () => { /* The reference can still be selected by hand. */ })}>
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}

const Problem = ({ path, error }: { path: string; error?: string }) => error ? <p className="reg-error" id={`${path}-error`}>{error}</p> : null;

const Listed = ({ items }: { items: CatalogItem[] }) => (
  <ul className="reg-listed" tabIndex={0} aria-label="Products found">
    {items.map((item, index) => <li key={index}><span>{item.name}</span><span>{item.price ? usdc(item.price) : "Quoted on request"}</span></li>)}
  </ul>
);

type PreviewItem = { name: string; price?: string; stock?: string | number; deliveryHours?: string | number };
const previewed = 4;

/** The dashboard's vendor card, filled in while the vendor types. */
function Preview({ values, items, busy }: { values: Values; items: PreviewItem[]; busy?: boolean }) {
  const wallet = values.wallet.trim();
  return (
    <section className="reg-card">
      <header>
        <AgentAvatar id="scout" size={52} paper="#f4f4f4" state={busy ? "orbit" : undefined} />
        <p>Scout looks for vendors. This is what it will find.</p>
      </header>
      <h2 data-empty={!values.name.trim() || undefined}>{values.name.trim() || "Your vendor name"}</h2>
      <p className="reg-tier">{TIERS[1].label}</p>
      <p className="reg-about" data-empty={!values.description.trim() || undefined}>{values.description.trim() || "Your description"}</p>
      <ul>
        {items.slice(0, previewed).map((item, index) => {
          // Typed prices are already in USDC. Prices read by Sentinel are in base units.
          const price = item.price && (values.source === "manual" ? item.price : usdcDecimal(item.price));
          const terms = [item.stock !== undefined && item.stock !== "" && `${item.stock} in stock`, item.deliveryHours && `delivered in ${item.deliveryHours} hours`].filter(Boolean).join(", ");
          return <li key={index}><b>{item.name}</b><span>{price ? `${price} USDC` : values.source === "manual" ? "No price yet" : "On request"}</span>{terms && <small>{terms}</small>}</li>;
        })}
        {items.length > previewed && <li>and {items.length - previewed} more</li>}
        {!items.length && <li data-empty>No products yet</li>}
      </ul>
      <p className="reg-wallet">Paid to <code>{wallet.length > 12 ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : wallet || "0x…"}</code></p>
    </section>
  );
}

const Next = () => (
  <section className="reg-next">
    <h2>After you register</h2>
    <ol>
      <li>The registry’s curator lists you on-chain at Tier 1. Agents can order from you right away. Buyers can cap what they spend with Tier 1 vendors.</li>
      <li>A good review after a paid delivery moves you to Tier 2, which agents choose first.</li>
    </ol>
  </section>
);
