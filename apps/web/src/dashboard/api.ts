import type { OrderDraft } from "../server/orders";
import type { TaskInput } from "../server/task-input";
import type { TaskDetail, TaskSummary } from "../server/tasks";

import type { Receipt, Review, VendorRecord } from "../server/trust";

export type ReceiptAction = "mint" | Review;
export type Catalogs = Record<string, { name: string; price?: string; stock?: number }[]>;
export type { OrderDraft, Receipt, Review, TaskDetail, TaskInput, TaskSummary, VendorRecord };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly errors?: Record<string, string>) {
    super(message);
  }
}

export async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? "GET",
    signal: !init?.method || init.method === "GET" ? AbortSignal.timeout(25_000) : undefined,
    headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error ?? "Something went wrong. Try again.", response.status, data.errors);
  return data as T;
}

const task = (id: string) => `/api/tasks/${encodeURIComponent(id)}`;

export const api = {
  tasks: () => call<{ tasks: TaskSummary[] }>("/api/tasks"),
  task: (id: string) => call<{ task: TaskDetail }>(task(id)),
  create: (input: TaskInput) => call<{ id: string }>("/api/tasks", { method: "POST", body: input }),
  readOrder: (text: string) => call<OrderDraft>("/api/tasks/order", { method: "POST", body: { text } }),
  update: (id: string, input: TaskInput) => call<{ task: TaskDetail["task"] }>(task(id), { method: "PATCH", body: input }),
  send: (id: string, text: string) => call<unknown>(`${task(id)}/messages`, { method: "POST", body: { text } }),
  decide: (id: string, runId: string, approve: boolean) => call<unknown>(`${task(id)}/decision`, { method: "POST", body: { runId, approve } }),
  vendors: (refresh = false) => call<{ vendors: VendorRecord[] }>("/api/vendors" + (refresh ? "?refresh" : "")),
  vendor: (id: string) => call<{ vendor: VendorRecord }>("/api/vendors?id=" + encodeURIComponent(id)),
  catalogs: () => call<{ catalogs: Catalogs }>("/api/vendors?catalog"),
  receipts: () => call<{ receipts: Receipt[] }>("/api/receipts"),
  receiptAction: (id: string, change: ReceiptAction) => call<{ receipts: Receipt[] }>("/api/receipts", {
    method: "POST", body: typeof change === "string" ? { id, action: change } : { id, action: "review", ...change },
  }),
  challenge: (address: string) => call<{ message: string }>("/api/session", { method: "POST", body: { action: "challenge", address } }),
  signIn: (signature: string) => call<unknown>("/api/session", { method: "POST", body: { signature } }),
  signOut: () => call<unknown>("/api/session", { method: "DELETE" }),
};

export function formatUsdc(units: string) {
  const value = BigInt(units);
  const whole = value / BigInt(1_000_000);
  const fraction = (value % BigInt(1_000_000)).toString().padStart(6, "0").replace(/0+$/, "");
  return `${whole.toLocaleString()}${fraction ? `.${fraction}` : ""} USDC`;
}

/** Base units back to the decimal string the forms accept. */
export const usdcInput = (units: string) => formatUsdc(units).replace(" USDC", "").replaceAll(",", "");

export const shortWallet = (wallet: string) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
