import { usePreferencesStore } from "@/modules/settings/preferences";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import type { PiConversation } from "./conversation";
import type { PiTabStatus } from "./tabStatus";

/** Pi can go on by itself, for example once a background subagent is done. */
const SETTLE_MS = 1500;

const folderName = (cwd: string) =>
  cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;

/** Null while Pi waits for no answer, or only for one to the user's command. */
export function questionMessage(
  {
    status,
    dialogs,
    pendingCommands,
  }: Pick<PiConversation, "status" | "dialogs" | "pendingCommands">,
  /** An extension shows a screen of its own, which can hold a question. */
  screenOpen: boolean,
  cwd: string,
): string | null {
  // The command that started a sequence is open for as long as Pi works.
  if (pendingCommands.length > 0 && status !== "running") return null;
  const question = dialogs[0]?.title.trim();
  if (question === undefined && !(screenOpen && status === "running")) {
    return null;
  }
  const message = `Needs your answer in ${folderName(cwd)}`;
  return question ? `${message}: ${question}` : message;
}

/** Null after the user stopped the work: they already know. */
export function finishedMessage(
  items: PiConversation["items"],
  cwd: string,
): string | null {
  let stopReason: string | null = null;
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index];
    if (item.kind !== "assistant") continue;
    stopReason = item.stopReason;
    break;
  }
  if (stopReason === "aborted") return null;
  const end = stopReason === "error" ? "Stopped with an error" : "Finished";
  return `${end} in ${folderName(cwd)}`;
}

function notify(tabId: number, title: string, body: string): void {
  const { piNotifications, piNotificationSound } =
    usePreferencesStore.getState();
  if (!piNotifications) return;
  const sound = piNotificationSound;
  invoke("pi_notify", { tabId, title, body, sound }).catch((e) =>
    console.warn("Could not send the notification", e),
  );
}

/** Tells the desktop when Pi starts to wait for an answer. */
export function useQuestionNotification(
  tabId: number,
  title: string,
  message: string | null,
): void {
  const latest = useRef({ title, message });
  latest.current = { title, message };
  const waiting = message !== null;
  // Not for the next one of several open questions: the user is there then.
  useEffect(() => {
    const { title, message } = latest.current;
    if (waiting && message) notify(tabId, title, message);
  }, [tabId, waiting]);
}

/** Tells the desktop when the tab goes from work to done. */
export function useFinishedNotification(
  tabId: number,
  title: string,
  cwd: string,
  items: PiConversation["items"],
  work: PiTabStatus | null,
): void {
  const latest = useRef({ title, cwd, items });
  latest.current = { title, cwd, items };
  const workedRef = useRef(false);
  useEffect(() => {
    if (work !== "done") {
      workedRef.current = work === "working";
      return;
    }
    // Also false for a session that was opened with its replies.
    if (!workedRef.current) return;
    const timer = setTimeout(() => {
      workedRef.current = false;
      const { title, cwd, items } = latest.current;
      const body = finishedMessage(items, cwd);
      if (body) notify(tabId, title, body);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [tabId, work]);
}
