"use client";

import { Loader, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { sellers } from "@sentinel/engine/sellers";
import { ApiError, usdcInput, type TaskDetail, type TaskInput } from "./api";

type Vendor = { name: string; wallet: string };
type Values = Required<Omit<TaskInput, "vendors">> & { vendors: Vendor[] };

function initial(task?: TaskDetail["task"]): Values {
  if (!task) return { description: "", budget: "10", cap: "10", count: "1", hours: "24", mandateId: "", autoPayLimit: "", vendors: [{ name: "", wallet: "" }] };
  return {
    description: task.description, budget: usdcInput(task.budget), cap: usdcInput(task.cap), count: String(task.count),
    hours: "", mandateId: task.mandateId ?? "", autoPayLimit: task.autoPayLimit ? usdcInput(task.autoPayLimit) : "",
    vendors: task.vendors.map((v) => ({ ...v })),
  };
}

/** Create or edit a task. The server runs the same validators as the Slack setup form. */
export function TaskForm({ task, onSubmit, onCancel }: { task?: TaskDetail["task"]; onSubmit: (input: TaskInput) => Promise<void>; onCancel?: () => void }) {
  const [values, setValues] = useState(() => initial(task));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const uid = useId();
  const editing = !!task;

  const set = (key: keyof Omit<Values, "vendors">) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const setVendor = (i: number, key: keyof Vendor, value: string) =>
    setValues((v) => ({ ...v, vendors: v.vendors.map((vendor, j) => (j === i ? { ...vendor, [key]: value } : vendor)) }));
  const addSeller = ({ name, wallet }: Vendor) => setValues((v) => {
    if (v.vendors.some((vendor) => vendor.wallet.trim().toLowerCase() === wallet.toLowerCase())) return v;
    const empty = v.vendors.findIndex((vendor) => !vendor.name.trim() && !vendor.wallet.trim());
    if (empty < 0 && v.vendors.length >= 20) return v;
    const vendors = empty < 0
      ? [...v.vendors, { name, wallet }]
      : v.vendors.map((vendor, index) => index === empty ? { name, wallet } : vendor);
    return { ...v, vendors };
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFailure(null);
    const rows = values.vendors.map((vendor, index) => ({ vendor, index }))
      .filter(({ vendor }) => vendor.name.trim() || vendor.wallet.trim());
    try {
      await onSubmit({ ...values, vendors: rows.map(({ vendor }) => vendor) });
    } catch (error) {
      if (error instanceof ApiError && error.errors) {
        setErrors(Object.fromEntries(Object.entries(error.errors).map(([field, message]) => {
          const match = /^(vendorName|vendorWallet)_(\d+)$/.exec(field);
          const row = match && rows[Number(match[2])];
          return [row ? `${match[1]}_${row.index}` : field, message];
        })));
      }
      else setFailure(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof Omit<Values, "vendors">, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input value={values[key]} onChange={set(key)} aria-invalid={!!errors[key] || undefined} aria-describedby={errors[key] || hint ? `${uid}-${key}` : undefined} {...props} />
      {errors[key] ? <span className="field-error" id={`${uid}-${key}`}>{errors[key]}</span> : hint && <span className="field-hint" id={`${uid}-${key}`}>{hint}</span>}
    </label>
  );

  return (
    <form className="task-form" onSubmit={submit} noValidate>
      {field("description", "Task", { maxLength: 150, placeholder: "Buy 10 wireless mice", required: true, autoFocus: !editing })}
      <div className="field-row">
        {field("budget", "Total budget (USDC)", { inputMode: "decimal", required: true })}
        {field("cap", "Max per payment", { inputMode: "decimal", required: true })}
      </div>
      <div className="field-row">
        {field("count", "Allowed payments", { inputMode: "numeric", required: true })}
        {field("hours", editing ? "Reset duration (hours)" : "Active for (hours)", { inputMode: "numeric", required: !editing, placeholder: editing ? "Keep" : undefined })}
      </div>
      {field("autoPayLimit", "Automatic simulation limit (USDC)", { inputMode: "decimal", placeholder: "Optional" }, "Quotes up to this amount can be simulated automatically. Leave blank to review every quote.")}
      {field("mandateId", "Testnet mandate ID", { inputMode: "numeric", placeholder: "Optional" }, "Uses the server default when blank. The contract enforces the on-chain mandate either way.")}

      <fieldset className="vendor-fields">
        <legend className="field-label">Verified vendors</legend>
        <div className="seller-picker" role="group" aria-label="Demo electronics sellers">
          {sellers.map((seller) => {
            const added = values.vendors.some((vendor) => vendor.wallet.trim().toLowerCase() === seller.wallet.toLowerCase());
            const full = values.vendors.length >= 20 && values.vendors.every((vendor) => vendor.name.trim() || vendor.wallet.trim());
            return <button key={seller.id} type="button" className="btn secondary sm" disabled={added || full || saving}
              onClick={() => addSeller(seller)} aria-label={added ? `${seller.name} added` : `Add ${seller.name}`}>
              {!added && <Plus size={13} />} {seller.name}
            </button>;
          })}
        </div>
        {errors.vendors && <span className="field-error">{errors.vendors}</span>}
        {values.vendors.map((vendor, i) => (
          <div key={i} className="vendor-edit">
            <div className="vendor-edit-inputs">
              <input value={vendor.name} placeholder="Vendor name" aria-label={`Vendor ${i + 1} name`} maxLength={80}
                aria-invalid={!!errors[`vendorName_${i}`] || undefined} aria-describedby={errors[`vendorName_${i}`] ? `${uid}-vendorName-${i}` : undefined} onChange={(e) => setVendor(i, "name", e.target.value)} />
              <input className="mono" value={vendor.wallet} placeholder="0x… receiving wallet" aria-label={`Vendor ${i + 1} wallet`} maxLength={42} spellCheck={false}
                aria-invalid={!!errors[`vendorWallet_${i}`] || undefined} aria-describedby={errors[`vendorWallet_${i}`] ? `${uid}-vendorWallet-${i}` : undefined} onChange={(e) => setVendor(i, "wallet", e.target.value)} />
              {errors[`vendorName_${i}`] && <span className="field-error" id={`${uid}-vendorName-${i}`}>{errors[`vendorName_${i}`]}</span>}
              {errors[`vendorWallet_${i}`] && <span className="field-error" id={`${uid}-vendorWallet-${i}`}>{errors[`vendorWallet_${i}`]}</span>}
            </div>
            <button type="button" className="icon-btn" aria-label={`Remove vendor ${i + 1}`} disabled={saving || values.vendors.length === 1}
              onClick={() => setValues((v) => ({ ...v, vendors: v.vendors.filter((_, j) => j !== i) }))}>
              <X size={15} />
            </button>
          </div>
        ))}
        {values.vendors.length < 20 && (
          <button type="button" className="btn ghost sm add-vendor" disabled={saving} onClick={() => setValues((v) => ({ ...v, vendors: [...v.vendors, { name: "", wallet: "" }] }))}>
            <Plus size={14} /> Add vendor
          </button>
        )}
      </fieldset>

      {failure && <div className="form-failure" role="alert">{failure}</div>}
      <div className="form-actions">
        <button className="btn primary" type="submit" disabled={saving}>
          {saving && <Loader size={14} className="spin" />} {editing ? "Save changes" : "Create task"}
        </button>
        {onCancel && <button className="btn ghost" type="button" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="form-note">{editing ? "Saving updates the Slack task card too." : "Sentinel posts the task in Slack and starts negotiation with approved seller agents."}</p>
    </form>
  );
}
