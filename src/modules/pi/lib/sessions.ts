import type { Tab } from "@/modules/tabs";
import { currentWorkspaceEnv } from "@/modules/workspace";
import { invoke } from "@tauri-apps/api/core";

export type PiSavedSession = {
  id: string;
  name: string | null;
  firstPrompt: string | null;
  modifiedMs: number;
};

/** Sessions Pi saved for this folder, newest first. */
export function listPiSessions(cwd: string): Promise<PiSavedSession[]> {
  return invoke<PiSavedSession[]>("pi_list_sessions", {
    cwd,
    workspace: currentWorkspaceEnv(),
  });
}

export function sessionLabel({ name, firstPrompt }: PiSavedSession): string {
  return name?.trim() || firstPrompt?.trim() || "Untitled session";
}

export function filterSessions(
  sessions: PiSavedSession[],
  query: string,
): PiSavedSession[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return sessions.filter((session) => {
    const text =
      `${sessionLabel(session)} ${session.firstPrompt ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

const UNITS = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["week", 7 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
] as const;

const relativeFormat = new Intl.RelativeTimeFormat("en");

export function relativeTime(ms: number, now: number): string {
  const age = now - ms;
  for (const [unit, size] of UNITS) {
    if (age >= size) {
      return relativeFormat.format(-Math.floor(age / size), unit);
    }
  }
  return "just now";
}

/** Session each Pi tab reported; a tab opened as new only learns it from Pi. */
const reportedSessions = new Map<number, string>();

export function reportPiTabSession(tabId: number, sessionId: string): void {
  reportedSessions.set(tabId, sessionId);
}

/** Two Pi processes writing one session file can damage it. */
export function findPiSessionTab(
  tabs: Tab[],
  sessionId: string,
): number | undefined {
  return tabs.find(
    (tab) =>
      tab.kind === "pi" &&
      (reportedSessions.get(tab.id) ?? tab.sessionId) === sessionId,
  )?.id;
}
