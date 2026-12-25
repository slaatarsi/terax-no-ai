import { create } from "zustand";
import { agentActivity } from "./agentActivity";
import type { PiConversation } from "./conversation";
import { newestRun } from "./sequence";
import { hasLiveSubagents } from "./subagents";

export type PiTabStatus = "working" | "done";

/** Null for a Pi that has not worked yet, or that is not running. */
export function tabStatus(conversation: PiConversation): PiTabStatus | null {
  const { status, items, subagents } = conversation;
  if (status === "starting" || status === "exited") return null;
  // A compaction or a retry is work too, though Pi calls itself idle.
  const activity = agentActivity(conversation, false);
  if (
    status === "running" ||
    (activity && !activity.question) ||
    hasLiveSubagents(subagents) ||
    // Pi is idle for a moment between two specs, and all the time with lanes.
    newestRun(items)?.status === "running"
  ) {
    return "working";
  }
  return items.some((item) => item.kind === "assistant") ? "done" : null;
}

/** False while a restart of Pi would cut off its start or its work. */
export function canReload(
  conversation: PiConversation,
  startError: string | null,
): boolean {
  const { status } = conversation;
  if (startError !== null || status === "exited") return true;
  return status === "idle" && tabStatus(conversation) !== "working";
}

type State = {
  statuses: Record<number, PiTabStatus | null>;
  setStatus: (tabId: number, status: PiTabStatus | null) => void;
};

export const usePiTabStatusStore = create<State>((set) => ({
  statuses: {},
  setStatus: (tabId, status) =>
    set((s) => ({ statuses: { ...s.statuses, [tabId]: status } })),
}));
