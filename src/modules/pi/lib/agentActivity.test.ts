import { describe, expect, it } from "vitest";
import { agentActivity } from "./agentActivity";
import {
  initialConversation,
  type PiAssistantItem,
  type PiBlock,
  type PiConversation,
  type PiConversationEvent,
  type PiItem,
  type PiNoticeItem,
  type PiToolRun,
  reduceConversation,
} from "./conversation";

const replay = (state: PiConversation, events: PiConversationEvent[]) =>
  events.reduce(reduceConversation, state);
const user = (id: number): PiItem => ({ kind: "user", id, text: "Go" });
const answer = (
  id: number,
  blocks: PiBlock[],
  patch: Partial<PiAssistantItem> = {},
): PiItem => ({
  kind: "assistant",
  id,
  blocks,
  streaming: true,
  stopReason: null,
  error: null,
  ...patch,
});
const notice = (
  id: number,
  kind: PiNoticeItem["notice"],
  text = "",
  status: PiNoticeItem["status"] = "active",
): PiItem => ({ kind: "notice", id, notice: kind, status, text });
const call = (id: string, name = "bash", args: unknown = null): PiBlock => ({
  type: "toolCall",
  id,
  name,
  args,
});
const toolRun = (
  id: string,
  name: string,
  args: unknown,
  running = true,
): PiToolRun => ({
  id,
  name,
  args,
  running,
  partialResult: null,
  result: null,
  isError: false,
  durationMs: null,
});
const question: PiConversation["dialogs"][number] = {
  type: "extension_ui_request",
  id: "q",
  method: "confirm",
  title: "Sure?",
  message: "",
};

const activity = (state: Partial<PiConversation>, stopping = false) =>
  agentActivity(
    { ...initialConversation, status: "running", ...state },
    stopping,
  );
const text = (state: Partial<PiConversation>, stopping = false) =>
  activity(state, stopping)?.text ?? null;

const command = toolRun("a", "bash", { command: "pnpm test" });
const busy: Partial<PiConversation> = {
  dialogs: [question],
  items: [
    user(1),
    answer(2, [call("a")], { streaming: false, stopReason: "toolUse" }),
    notice(3, "retry", "Retry 1 of 3: Overloaded"),
    notice(4, "compaction"),
  ],
  tools: { a: command },
};

describe("agentActivity", () => {
  it("lets the first match win", () => {
    expect(text({ ...busy, status: "starting" })).toBeNull();
    expect(text({ ...busy, status: "exited" }, true)).toBeNull();
    expect(activity(busy, true)).toMatchObject({
      text: "Waiting for your answer",
      question: true,
    });
    const answered = { ...busy, dialogs: [] };
    expect(text(answered, true)).toBe("Stopping");
    expect(text(answered)).toBe("Compacting the conversation");
    const items = busy.items?.slice(0, 3);
    expect(text({ ...answered, items })).toBe("Retry 1 of 3: Overloaded");
    expect(text({ ...answered, items: items?.slice(0, 2) })).toBe(
      "Run pnpm test",
    );
  });

  it("shows a compaction while idle, and nothing else", () => {
    const idle = { status: "idle" as const, tools: busy.tools };
    expect(text({ ...idle, items: [notice(1, "compaction")] })).toBe(
      "Compacting the conversation",
    );
    expect(text({ ...idle, items: busy.items?.slice(0, 2) }, true)).toBeNull();
    const over = [
      notice(1, "compaction", "Summary", "done"),
      notice(2, "retry", "Retry failed", "failed"),
    ];
    expect(text({ ...idle, items: over })).toBeNull();
    expect(text({ items: over })).toBe("Working");
  });

  it("shows the first running tool and counts the others", () => {
    const items = [
      user(1),
      answer(2, [call("a"), call("b"), call("c")], {
        streaming: false,
        stopReason: "toolUse",
      }),
    ];
    const read = toolRun("b", "read", { path: "src/a.ts" });
    const other = toolRun("c", "deploy", {});
    expect(activity({ items, tools: { a: command } })).toEqual({
      question: false,
      text: "Run pnpm test",
      detail: "Running",
      announcement: "Running a command",
    });
    expect(
      activity({
        items,
        tools: { a: { ...command, running: false }, b: read, c: other },
      }),
    ).toEqual({
      question: false,
      text: "Read src/a.ts",
      detail: "Running, +1 more",
      announcement: "Running a tool",
    });
  });

  it("shows a tool call until it runs", () => {
    const items = [user(1), answer(2, [call("a")])];
    expect(activity({ items })).toMatchObject({
      text: "Preparing bash",
      announcement: "Preparing a tool",
    });
    const done = { a: { ...command, running: false } };
    expect(text({ items, tools: done })).toBe("Working");
    const stopped = answer(2, [call("a")], {
      streaming: false,
      stopReason: "aborted",
    });
    expect(text({ items: [user(1), stopped] })).toBe("Working");
  });

  it("follows the block that streams", () => {
    const thinking: PiBlock = { type: "thinking", text: "Hm" };
    const writing: PiBlock = { type: "text", text: "Hello" };
    expect(text({ items: [user(1), answer(2, [thinking])] })).toBe("Thinking");
    expect(text({ items: [user(1), answer(2, [thinking, writing])] })).toBe(
      "Writing",
    );
    const ended = answer(2, [writing], { streaming: false });
    expect(text({ items: [user(1), ended] })).toBe("Working");
    expect(text({ items: [user(1), answer(2, [])] })).toBe("Working");
    expect(text({})).toBe("Working");
  });

  it("ignores everything before the newest prompt", () => {
    const { items = [], tools } = busy;
    expect(text({ items: [...items, user(5)], tools })).toBe("Working");
  });

  it("leaves nothing after a stop, a failed retry or an exit", () => {
    const busyWithRetry = replay(initialConversation, [
      { type: "agent_start" },
      {
        type: "auto_retry_start",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 1,
        errorMessage: "Overloaded",
      },
    ]);
    expect(agentActivity(busyWithRetry, false)?.text).toBe(
      "Retry 1 of 3: Overloaded",
    );
    const settled = replay(busyWithRetry, [
      {
        type: "auto_retry_end",
        success: false,
        finalError: "Retry cancelled",
      },
      { type: "agent_settled", aborted: true },
    ]);
    expect(agentActivity(settled, true)).toBeNull();
    const exited = replay(busyWithRetry, [
      { type: "client_exit", code: 1, stderrTail: "" },
    ]);
    expect(agentActivity(exited, true)).toBeNull();
  });
});
