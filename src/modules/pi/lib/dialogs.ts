import type { PiDialogRequest, PiRecord, PiUiResponse } from "./protocol";
import { isComposing, type PromptKey } from "./view";

/** The chosen or typed text, yes or no, or null to cancel. */
export type PiDialogAnswer = string | boolean | null;

function dialogResponse(id: string, answer: PiDialogAnswer): PiUiResponse {
  if (answer === null) return { id, cancelled: true };
  return typeof answer === "boolean"
    ? { id, confirmed: answer }
    : { id, value: answer };
}

export type PiDialogTracker = {
  onEvent: (event: PiRecord) => void;
  answer: (id: string, answer: PiDialogAnswer) => void;
  dispose: () => void;
};

/** Sends one response per dialog, and closes those Pi resolves by timeout. */
export function createDialogTracker(
  send: (response: PiUiResponse) => void,
  onClosed: (id: string) => void,
): PiDialogTracker {
  const open = new Map<string, ReturnType<typeof setTimeout> | undefined>();
  const close = (id: string): boolean => {
    if (!open.has(id)) return false;
    clearTimeout(open.get(id));
    open.delete(id);
    onClosed(id);
    return true;
  };
  return {
    onEvent(event) {
      if (event.type !== "extension_ui_request") return;
      switch (event.method) {
        case "select":
        case "confirm":
        case "input":
        case "editor": {
          // Pi counts from the request, also while other dialogs come first.
          const { id, timeout } = event;
          open.set(
            id,
            timeout ? setTimeout(() => close(id), timeout) : undefined,
          );
        }
      }
    },
    answer(id, answer) {
      if (close(id)) send(dialogResponse(id, answer));
    },
    dispose() {
      for (const timer of open.values()) clearTimeout(timer);
      open.clear();
    },
  };
}

export type DialogKey = PromptKey & { ctrlKey: boolean; metaKey: boolean };

/** `submit` applies to the text field only; buttons handle Enter themselves. */
export function dialogKeyAction(
  event: DialogKey,
  method: PiDialogRequest["method"],
): "submit" | "cancel" | null {
  if (isComposing(event)) return null;
  if (event.key === "Escape") return "cancel";
  if (event.key !== "Enter") return null;
  if (method === "input") return "submit";
  return method === "editor" && (event.ctrlKey || event.metaKey)
    ? "submit"
    : null;
}

/** `current` is -1 while no choice has the focus. */
export function nextChoice(
  key: string,
  current: number,
  count: number,
): number | null {
  if (count === 0) return null;
  if (key === "ArrowDown" || key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowUp" || key === "ArrowLeft") {
    return current <= 0 ? count - 1 : current - 1;
  }
  return null;
}
