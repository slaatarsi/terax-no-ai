import { expect, it, vi } from "vitest";
import { initialConversation, type PiConversation } from "./lib/conversation";
import { finishedMessage, questionMessage } from "./lib/notify";
import { parseSequence } from "./lib/sequence";
import { tabStatus } from "./lib/tabStatus";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));

const status = (patch: Partial<PiConversation>) =>
  tabStatus({ ...initialConversation, ...patch });
const items: PiConversation["items"] = [
  { kind: "user", id: 1, text: "Go" },
  {
    kind: "assistant",
    id: 2,
    blocks: [{ type: "text", text: "Done" }],
    streaming: false,
    stopReason: "stop",
    error: null,
  },
];
const dialogs: PiConversation["dialogs"] = [
  { type: "extension_ui_request", id: "a", method: "input", title: "Name" },
];

it("says nothing about a tab without work, or without a running Pi", () => {
  expect(status({ status: "starting" })).toBeNull();
  expect(status({ status: "idle" })).toBeNull();
  expect(status({ status: "idle", dialogs })).toBeNull();
  expect(status({ status: "exited", items })).toBeNull();
});

it("tells work from finished work", () => {
  expect(status({ status: "running" })).toBe("working");
  expect(status({ status: "running", items, dialogs })).toBe("working");
  expect(status({ status: "idle", items })).toBe("done");
});

it("counts a compaction as work", () => {
  const compaction = {
    kind: "notice",
    id: 3,
    notice: "compaction",
    status: "active",
    text: "",
  } as const;
  expect(status({ status: "idle", items: [...items, compaction] })).toBe(
    "working",
  );
});

it("counts a running sequence as work, also between two specs", () => {
  const sequence = (runStatus: string) => {
    const run = parseSequence([
      JSON.stringify({
        id: "r",
        kind: "specs",
        template: "implement",
        status: runStatus,
        steps: [],
      }),
    ]);
    if (!run) throw new Error("malformed run");
    return status({
      status: "idle",
      items: [...items, { kind: "sequence", id: 3, run }],
    });
  };
  expect(sequence("running")).toBe("working");
  expect(sequence("completed")).toBe("done");
});

it("tells that Pi waits for an answer, but not to the user's own command", () => {
  const ask = (patch: Partial<PiConversation>, screenOpen = false) =>
    questionMessage(
      { ...initialConversation, status: "running", ...patch },
      screenOpen,
      "C:/work/project",
    );
  expect(ask({})).toBeNull();
  expect(ask({ dialogs })).toBe("Needs your answer in project: Name");
  expect(ask({}, true)).toBe("Needs your answer in project");
  // The user opened it, such as the menu of an extension.
  expect(ask({ status: "idle" }, true)).toBeNull();
  const item = {
    kind: "command",
    id: 1,
    text: "/x",
    output: "",
    interactive: false,
  } as const;
  const pendingCommands = [{ key: 1, item }];
  expect(ask({ status: "idle", dialogs, pendingCommands })).toBeNull();
  // A sequence command stays pending while Pi works on the specs.
  expect(ask({ dialogs, pendingCommands })).not.toBeNull();
});

it("says how and where the work ended, but not after the user stopped it", () => {
  const end = (stopReason: string) =>
    finishedMessage(
      items.map((item) =>
        item.kind === "assistant" ? { ...item, stopReason } : item,
      ),
      "C:/work/project/",
    );
  expect(end("stop")).toBe("Finished in project");
  expect(end("error")).toBe("Stopped with an error in project");
  expect(end("aborted")).toBeNull();
});
