import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialConversation, reduceConversation } from "./conversation";
import { createDialogTracker, dialogKeyAction, nextChoice } from "./dialogs";
import type { PiDialogRequest, PiUiResponse } from "./protocol";

const base = { type: "extension_ui_request" as const, title: "Question" };
const select: PiDialogRequest = {
  ...base,
  id: "select",
  method: "select",
  options: ["Allow", "Block"],
};
const confirm: PiDialogRequest = {
  ...base,
  id: "confirm",
  method: "confirm",
  message: "",
};
const input: PiDialogRequest = { ...base, id: "input", method: "input" };
const editor: PiDialogRequest = { ...base, id: "editor", method: "editor" };

function setup(...dialogs: PiDialogRequest[]) {
  let state = initialConversation;
  const sent: PiUiResponse[] = [];
  const tracker = createDialogTracker(
    (response) => sent.push(response),
    (id) => {
      state = reduceConversation(state, { type: "client_dialog_closed", id });
    },
  );
  for (const dialog of dialogs) {
    tracker.onEvent(dialog);
    state = reduceConversation(state, dialog);
  }
  return { tracker, sent, open: () => state.dialogs.map(({ id }) => id) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("answers", () => {
  it.each([
    [select, "Block", { id: "select", value: "Block" }],
    [confirm, true, { id: "confirm", confirmed: true }],
    [confirm, false, { id: "confirm", confirmed: false }],
    [input, "", { id: "input", value: "" }],
    [editor, "a\nb", { id: "editor", value: "a\nb" }],
    [select, null, { id: "select", cancelled: true }],
    [confirm, null, { id: "confirm", cancelled: true }],
    [input, null, { id: "input", cancelled: true }],
    [editor, null, { id: "editor", cancelled: true }],
  ])("sends one response for $method", (dialog, answer, response) => {
    const { tracker, sent, open } = setup(dialog);
    tracker.answer(dialog.id, answer);
    tracker.answer(dialog.id, null);
    expect(sent).toEqual([response]);
    expect(open()).toEqual([]);
  });

  it("keeps two dialogs in order", () => {
    const { tracker, sent, open } = setup(select, input);
    expect(open()).toEqual(["select", "input"]);
    tracker.answer("select", "Allow");
    expect(open()).toEqual(["input"]);
    tracker.answer("input", "text");
    expect(sent.map(({ id }) => id)).toEqual(["select", "input"]);
    expect(open()).toEqual([]);
  });
});

describe("timeouts", () => {
  it("closes a dialog without a response, also behind another one", () => {
    const { tracker, sent, open } = setup(select, { ...input, timeout: 5000 });
    vi.advanceTimersByTime(4999);
    expect(open()).toEqual(["select", "input"]);
    vi.advanceTimersByTime(1);
    expect(open()).toEqual(["select"]);
    tracker.answer("input", "late");
    expect(sent).toEqual([]);
  });

  it("stops with an answer or the session", () => {
    const { tracker } = setup(
      { ...input, timeout: 5000 },
      { ...select, timeout: 5000 },
    );
    tracker.answer("input", "in time");
    expect(vi.getTimerCount()).toBe(1);
    tracker.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("maps keys to submit and cancel", () => {
  const key = (name: string, patch = {}) => ({
    key: name,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    isComposing: false,
    keyCode: 0,
    ...patch,
  });
  expect(dialogKeyAction(key("Escape"), "select")).toBe("cancel");
  expect(dialogKeyAction(key("Enter"), "select")).toBeNull();
  expect(dialogKeyAction(key("Enter"), "input")).toBe("submit");
  expect(dialogKeyAction(key("Enter"), "editor")).toBeNull();
  expect(dialogKeyAction(key("Enter", { ctrlKey: true }), "editor")).toBe(
    "submit",
  );
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    expect(dialogKeyAction(key("Enter", composing), "input")).toBeNull();
    expect(dialogKeyAction(key("Escape", composing), "input")).toBeNull();
  }
});

it("moves between choices with the arrow keys", () => {
  expect(nextChoice("ArrowDown", -1, 3)).toBe(0);
  expect(nextChoice("ArrowDown", 2, 3)).toBe(0);
  expect(nextChoice("ArrowUp", -1, 3)).toBe(2);
  expect(nextChoice("ArrowUp", 0, 3)).toBe(2);
  expect(nextChoice("ArrowUp", 2, 3)).toBe(1);
  expect(nextChoice("a", 0, 3)).toBeNull();
  expect(nextChoice("ArrowDown", -1, 0)).toBeNull();
});
