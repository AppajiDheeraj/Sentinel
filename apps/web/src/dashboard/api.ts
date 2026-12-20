import type { TaskInput } from "../server/task-input";
import type { TaskDetail, TaskSummary } from "../server/tasks";

export type { TaskDetail, TaskInput, TaskSummary };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly errors?: Record<string, string>) {
    super(message);
  }
}

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? "GET",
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
  update: (id: string, input: TaskInput) => call<{ task: TaskDetail["task"] }>(task(id), { method: "PATCH", body: input }),
  send: (id: string, text: string) => call<unknown>(`${task(id)}/messages`, { method: "POST", body: { text } }),
  decide: (id: string, runId: string, approve: boolean) => call<unknown>(`${task(id)}/decision`, { method: "POST", body: { runId, approve } }),
  signIn: (password: string) => call<unknown>("/api/session", { method: "POST", body: { password } }),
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
