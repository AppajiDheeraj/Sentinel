"use client";

import { Loader } from "lucide-react";
import { useId, useState } from "react";
import { ApiError, usdcInput, type TaskDetail, type TaskInput, type VendorRecord } from "./api";

type TextKey = Exclude<keyof TaskInput, "trustedOnly">;
type Values = Record<TextKey, string> & { trustedOnly: boolean };

function initial(task?: TaskDetail["task"]): Values {
  if (!task) return { description: "", tier2Budget: "100", tier1Budget: "80", cap: "100", count: "1", hours: "24", mandateId: "", autoPayLimit: "", trustedOnly: false };
  return {
    description: task.description, cap: usdcInput(task.cap), count: String(task.count), hours: "",
    mandateId: task.mandateId ?? "", autoPayLimit: task.autoPayLimit ? usdcInput(task.autoPayLimit) : "",
    trustedOnly: !!task.trustedOnly, tier2Budget: usdcInput(task.tier2Budget ?? task.budget),
    tier1Budget: task.trustedOnly ? "80" : usdcInput(task.tier1Budget ?? task.budget),
  };
}

/** Create or edit a task. The server runs the same validators as the Slack setup form. */
export function TaskForm({ task, vendors, onSubmit, onCancel }: { task?: TaskDetail["task"]; vendors: VendorRecord[]; onSubmit: (input: TaskInput) => Promise<void>; onCancel?: () => void }) {
  const [values, setValues] = useState(() => initial(task));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const uid = useId();
  const editing = !!task;
  const noTrusted = values.trustedOnly && vendors.length > 0 && !vendors.some((vendor) => vendor.tier === 2);

  const set = (key: TextKey) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFailure(null);
    try {
      await onSubmit(values);
    } catch (error) {
      if (error instanceof ApiError && error.errors) setErrors(error.errors);
      else setFailure(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const field = (key: TextKey, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input value={values[key]} onChange={set(key)} aria-invalid={!!errors[key] || undefined} aria-describedby={errors[key] || hint ? `${uid}-${key}` : undefined} {...props} />
      {errors[key] ? <span className="field-error" id={`${uid}-${key}`}>{errors[key]}</span> : hint && <span className="field-hint" id={`${uid}-${key}`}>{hint}</span>}
    </label>
  );

  return (
    <form className="task-form" onSubmit={submit} noValidate>
      {field("description", "Task", { maxLength: 150, placeholder: "Buy 10 wireless mice", required: true, autoFocus: !editing })}
      <label className="check">
        <input type="checkbox" checked={!values.trustedOnly} onChange={(e) => setValues((v) => ({ ...v, trustedOnly: !e.target.checked }))} />
        Also buy from Tier 1 vendors
      </label>
      {(noTrusted || errors.trustedOnly) && <span className="field-error" role="alert">{errors.trustedOnly ?? "No vendor is Tier 2 yet. Vendors earn it from good reviews, so tick Tier 1 for now."}</span>}
      <div className="field-row">
        {field("tier2Budget", "Tier 2 budget (USDC)", { inputMode: "decimal", required: true })}
        {!values.trustedOnly && field("tier1Budget", "Tier 1 budget (USDC)", { inputMode: "decimal", required: true })}
      </div>
      <span className="field-hint">{values.trustedOnly ? "Only trusted vendors can receive an order." : "Tier 2 vendors are preferred. Tier 1 is unproven, so keep its budget smaller. Tier 0 never receives an order."}</span>
      {field("cap", "Max per payment", { inputMode: "decimal", required: true })}
      <div className="field-row">
        {field("count", "Allowed payments", { inputMode: "numeric", required: true })}
        {field("hours", editing ? "Reset duration (hours)" : "Active for (hours)", { inputMode: "numeric", required: !editing, placeholder: editing ? "Keep" : undefined })}
      </div>
      {field("autoPayLimit", "Automatic simulation limit (USDC)", { inputMode: "decimal", placeholder: "Optional" }, "Quotes up to this amount can be simulated automatically. Leave blank to review every quote.")}
      {field("mandateId", "Testnet mandate ID", { inputMode: "numeric", placeholder: "Optional" }, "Uses the server default when blank. The contract enforces the on-chain mandate either way.")}

      {failure && <div className="form-failure" role="alert">{failure}</div>}
      <div className="form-actions">
        <button className="btn primary" type="submit" disabled={saving || noTrusted}>
          {saving && <Loader size={14} className="spin" />} {editing ? "Save changes" : "Create task"}
        </button>
        {onCancel && <button className="btn ghost" type="button" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="form-note">{editing ? "Saving updates the Slack task card too." : "Sentinel posts the task in Slack and starts negotiation with eligible vendors."}</p>
    </form>
  );
}
