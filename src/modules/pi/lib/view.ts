import type {
  PiConversation,
  PiItem,
  PiNotification,
  PiToolRun,
  PiUserItem,
} from "./conversation";
import type { PiCommand, PiResponseData } from "./protocol";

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
  "path",
  "file_path",
  "pattern",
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

export type PiToolState = "running" | "done" | "failed";

/** `pending`: a call without a run may still start. */
export function toolState(
  run: PiToolRun | undefined,
  pending: boolean,
): PiToolState {
  if (!run) return pending ? "running" : "failed";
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
