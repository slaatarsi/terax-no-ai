import type {
  PiConversation,
  PiItem,
  PiNotification,
  PiToolRun,
  PiUserItem,
} from "./conversation";
import type { PiCommand, PiResponseData, PiSessionStats } from "./protocol";

export type PiPromptBlock = {
  id: number;
  /** Null for whatever came before the first prompt. */
  prompt: PiUserItem | null;
  items: Exclude<PiItem, PiUserItem>[];
  /** Only the runs of this block's own tool calls. */
  runs: Record<string, PiToolRun>;
};

export function groupPromptBlocks(
  items: PiItem[],
  tools: Record<string, PiToolRun>,
): PiPromptBlock[] {
  const blocks: PiPromptBlock[] = [];
  for (const item of items) {
    if (item.kind === "user") {
      blocks.push({ id: item.id, prompt: item, items: [], runs: {} });
      continue;
    }
    if (blocks.length === 0) {
      blocks.push({ id: item.id, prompt: null, items: [], runs: {} });
    }
    const block = blocks[blocks.length - 1];
    block.items.push(item);
    if (item.kind !== "assistant") continue;
    for (const part of item.blocks) {
      if (part.type === "toolCall" && tools[part.id]) {
        block.runs[part.id] = tools[part.id];
      }
    }
  }
  return blocks;
}

export function samePromptBlock(a: PiPromptBlock, b: PiPromptBlock): boolean {
  const runIds = Object.keys(b.runs);
  return (
    a.id === b.id &&
    a.prompt === b.prompt &&
    a.items.length === b.items.length &&
    a.items.every((item, index) => item === b.items[index]) &&
    Object.keys(a.runs).length === runIds.length &&
    runIds.every((id) => a.runs[id] === b.runs[id])
  );
}

const SUMMARY_KEYS = [
  "command",
  // Before the path: a search is known by what it looks for.
  "pattern",
  "path",
  "file_path",
  "query",
  "url",
];
const MAX_SUMMARY = 160;

export function summarizeToolArgs(args: unknown): string {
  if (args == null) return "";
  let summary: unknown = args;
  if (typeof args === "object") {
    const record = args as Record<string, unknown>;
    summary =
      [
        ...SUMMARY_KEYS.map((key) => record[key]),
        ...Object.values(record),
      ].find((value) => typeof value === "string" && value.trim()) ??
      (Object.keys(record).length > 0 ? JSON.stringify(record) : "");
  }
  // Cut first: a tool can carry a whole file in one argument.
  const text = String(summary)
    .trimStart()
    .slice(0, MAX_SUMMARY * 4)
    .replace(/\s+/g, " ")
    .trim();
  return text.length > MAX_SUMMARY
    ? `${text.slice(0, MAX_SUMMARY - 3)}...`
    : text;
}

export type PiToolState =
  | "pending"
  | "running"
  | "done"
  | "failed"
  | "no-result";

/** `pending`: a call without a run may still start. */
export function toolState(
  run: PiToolRun | undefined,
  pending: boolean,
): PiToolState {
  if (!run) return pending ? "pending" : "no-result";
  if (run.running) return "running";
  return run.isError ? "failed" : "done";
}

export function promptCommand(
  text: string,
  status: PiConversation["status"],
): Extract<PiCommand, { type: "prompt" }> | null {
  if (!text.trim()) return null;
  if (status === "idle") return { type: "prompt", message: text };
  if (status === "running") {
    return { type: "prompt", message: text, streamingBehavior: "steer" };
  }
  return null;
}

/** The state of the prompt box in words. */
export function promptPlaceholder(
  status: PiConversation["status"],
  startFailed: boolean,
  question: boolean,
): string {
  if (status === "exited") return "Pi has exited";
  if (startFailed) return "Pi could not start";
  if (question) return "Pi is waiting for your answer above";
  if (status === "starting") return "Starting Pi";
  return status === "running" ? "Steer the current run" : "Ask Pi";
}

export type PromptKey = {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
};

export function isComposing(event: PromptKey): boolean {
  // WebKit ends the composition before the Enter that confirms it; only the
  // key code 229 still marks that key as belonging to the IME.
  return event.isComposing || event.keyCode === 229;
}

export function promptKeyAction(
  event: PromptKey,
  running: boolean,
): "send" | "stop" | null {
  if (isComposing(event)) return null;
  if (event.key === "Enter" && !event.shiftKey) return "send";
  if (event.key === "Escape" && running) return "stop";
  return null;
}

/** `complete`: the draft already holds the selected command, so Enter sends. */
export function suggestionKeyAction(
  event: PromptKey,
  complete: boolean,
): "next" | "previous" | "accept" | "close" | null {
  if (isComposing(event) || event.shiftKey) return null;
  switch (event.key) {
    case "ArrowDown":
      return "next";
    case "ArrowUp":
      return "previous";
    case "Tab":
      return "accept";
    case "Enter":
      return complete ? null : "accept";
    case "Escape":
      return "close";
    default:
      return null;
  }
}

function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  if (count < 10_000) return `${(count / 1000).toFixed(1)}k`;
  if (count < 1_000_000) return `${Math.round(count / 1000)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export type PiUsageLevel = "ok" | "warning" | "critical";

export function usageLevel(percent: number): PiUsageLevel {
  if (percent >= 90) return "critical";
  return percent >= 70 ? "warning" : "ok";
}

/** The levels for those who do not see the colors. */
export const LEVEL_WORDS = { warning: "high", critical: "critical" } as const;

export type PiUsagePart = { label: string; text: string };

/** Set by the pi-claude-subscription-connector extension. */
const ACCOUNT_USAGE_KEY = "0-claude-max";

/**
 * Splits out the percentages of the account usage. Other status texts stay
 * whole: their percentages may count what is left instead of what is used.
 */
export function statusParts(
  key: string,
  text: string,
): { text: string; level?: PiUsageLevel }[] {
  if (key !== ACCOUNT_USAGE_KEY) return [{ text }];
  return text
    .split(/(\d+%)/)
    .filter(Boolean)
    .map((part) =>
      /^\d+%$/.test(part)
        ? { text: part, level: usageLevel(Number.parseInt(part, 10)) }
        : { text: part },
    );
}

/** The limits of the account usage that are nearly used up; "" if none is. */
export function highQuotas(key: string, text: string): string {
  return text
    .split(" · ")
    .filter((quota) =>
      statusParts(key, quota).some(({ level }) => level && level !== "ok"),
    )
    .join(" · ");
}

/** The token and cost figures of Pi's own footer, in the same order. */
export function usageParts({ tokens, cost }: PiSessionStats): PiUsagePart[] {
  const parts: PiUsagePart[] = [];
  const add = (label: string, count: number) => {
    if (count) parts.push({ label, text: formatTokens(count) });
  };
  add("Input tokens", tokens.input);
  add("Output tokens", tokens.output);
  add("Cache read tokens", tokens.cacheRead);
  add("Cache write tokens", tokens.cacheWrite);
  if (cost)
    parts.push({ label: "Cost at API prices", text: `$${cost.toFixed(3)}` });
  return parts;
}

const formatFull = (count: number) => count.toLocaleString("en-US");

/** The context for the status bar and, as `parts`, for its details. */
export function contextFigures({ contextUsage }: PiSessionStats) {
  if (!contextUsage) return null;
  const { tokens, percent, contextWindow } = contextUsage;
  const level = percent === null ? undefined : usageLevel(percent);
  const used =
    [
      tokens !== null && formatFull(tokens),
      percent !== null && `(${percent.toFixed(1)}%)`,
    ]
      .filter(Boolean)
      .join(" ") || "Unknown until the next reply";
  const capacity = formatFull(contextWindow);
  const parts: PiUsagePart[] = [
    { label: "Used", text: used },
    { label: "Capacity", text: capacity },
  ];
  if (tokens !== null) {
    const remaining = formatFull(Math.max(0, contextWindow - tokens));
    parts.push({ label: "Remaining", text: remaining });
  }
  const known = tokens !== null || percent !== null;
  const label = [
    `Context used: ${known ? `${used} of ${capacity} tokens` : used}`,
    level && level !== "ok" && LEVEL_WORDS[level],
  ];
  return { percent, level, label: label.filter(Boolean).join(", "), parts };
}

export type PiSessionState =
  | "Starting"
  | "Ready"
  | "Working"
  | "Needs an answer"
  | "Exited";

export function sessionState(
  { status, dialogs }: Pick<PiConversation, "status" | "dialogs">,
  failed: boolean,
  busy: boolean,
): PiSessionState {
  if (failed || status === "exited") return "Exited";
  if (dialogs.length > 0) return "Needs an answer";
  if (status === "starting") return "Starting";
  return busy ? "Working" : "Ready";
}

export function restoreDraft(texts: string[], draft: string): string {
  return [...texts, draft].filter((text) => text.trim()).join("\n\n");
}

export type PiRequest = <C extends PiCommand>(
  command: C,
) => Promise<PiResponseData[C["type"]]>;

export type PiStopResult = { restored: string[]; error: string | null };

export async function stopRun(
  request: PiRequest,
  onAbortError: (error: string) => void,
): Promise<PiStopResult> {
  let result: PiStopResult;
  try {
    const { steering, followUp } = await request({ type: "clear_queue" });
    result = { restored: [...steering, ...followUp], error: null };
  } catch (e) {
    result = { restored: [], error: errorText(e) };
  }
  // Not awaited: Pi answers only once idle, and the text must not wait for it.
  request({ type: "abort" }).catch((e) => onAbortError(errorText(e)));
  return result;
}

/**
 * Without a session: a second Pi writing to the tab's session file can damage
 * it. The profile name is a plain word, so no shell needs it quoted.
 */
export function terminalPiCommand(profile: string | null): string {
  return `${profile ?? "pi"} --no-session`;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Pi writes a session to disk with its first message, not before. */
export function resumableSessionId(
  conversation: PiConversation,
  startedWith: string | null,
): string | null {
  const saved = conversation.items.some(
    (item) =>
      item.kind === "user" ||
      (item.kind === "assistant" && item.stopReason !== null),
  );
  return saved ? (conversation.sessionId ?? startedWith) : startedWith;
}

/** Warnings and errors after `lastId`; all of them if it is not in the list. */
export function newAlerts(
  notifications: PiNotification[],
  lastId: string | undefined,
): PiNotification[] {
  const last = notifications.findIndex(({ id }) => id === lastId);
  return notifications
    .slice(last + 1)
    .filter(({ level }) => level === "warning" || level === "error");
}

export type ScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

/**
 * Output can grow between a scroll and its event, so distance from the bottom
 * alone does not mean the user left it: only moving up does.
 */
export function followsOutput(
  following: boolean,
  previousTop: number,
  { scrollTop, scrollHeight, clientHeight }: ScrollMetrics,
): boolean {
  const movedUp = scrollTop < previousTop;
  const distance = scrollHeight - clientHeight - scrollTop;
  if (distance <= (movedUp ? 1 : 24)) return true;
  return following && !movedUp;
}
