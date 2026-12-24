import { expect, it, vi } from "vitest";
import {
  initialConversation,
  type PiConversation,
  type PiItem,
  type PiToolRun,
} from "./conversation";
import { initialSession, reduceSession } from "./usePiSession";
import {
  contextFigures,
  followsOutput,
  groupPromptBlocks,
  highQuotas,
  newAlerts,
  type PiRequest,
  promptCommand,
  promptKeyAction,
  promptPlaceholder,
  restoreDraft,
  resumableSessionId,
  samePromptBlock,
  sessionState,
  statusParts,
  stopRun,
  suggestionKeyAction,
  summarizeToolArgs,
  toolState,
  usageLevel,
} from "./view";

const user = (id: number, text: string): PiItem => ({ kind: "user", id, text });
const answer = (id: number, toolId: string): PiItem => ({
  kind: "assistant",
  id,
  blocks: [{ type: "toolCall", id: toolId, name: "bash", args: {} }],
  streaming: false,
  stopReason: "toolUse",
  error: null,
});
const run = (id: string, patch: Partial<PiToolRun> = {}): PiToolRun => ({
  id,
  name: "bash",
  args: {},
  running: false,
  partialResult: null,
  result: null,
  isError: false,
  durationMs: null,
  ...patch,
});

it("groups everything after a prompt into its block", () => {
  const notice: PiItem = {
    kind: "notice",
    id: 1,
    notice: "error",
    status: "failed",
    text: "x",
  };
  const items = [notice, user(2, "a"), answer(3, "t1"), user(4, "b")];
  const tools = { t1: run("t1"), other: run("other") };
  expect(groupPromptBlocks(items, tools)).toEqual([
    { id: 1, prompt: null, items: [notice], runs: {} },
    { id: 2, prompt: items[1], items: [items[2]], runs: { t1: tools.t1 } },
    { id: 4, prompt: items[3], items: [], runs: {} },
  ]);
});

it("sees only the changed block as different", () => {
  const items = [user(1, "a"), answer(2, "t1"), user(3, "b"), answer(4, "t2")];
  const tools = { t1: run("t1"), t2: run("t2", { running: true }) };
  const before = groupPromptBlocks(items, tools);
  const toolDone = groupPromptBlocks(items, { ...tools, t2: run("t2") });
  const delta = groupPromptBlocks(
    [...items.slice(0, 3), answer(4, "t2")],
    tools,
  );
  for (const after of [toolDone, delta]) {
    expect(samePromptBlock(before[0], after[0])).toBe(true);
    expect(samePromptBlock(before[1], after[1])).toBe(false);
  }
});

it.each([
  [null, ""],
  [{}, ""],
  ["raw", "raw"],
  [{ timeout: 5, command: "ls\n  -la" }, "ls -la"],
  [{ content: "body", path: "src/a.ts" }, "src/a.ts"],
  [{ path: "src", pattern: "TODO" }, "TODO"],
  [{ count: 2, label: "custom" }, "custom"],
  [{ count: 2 }, '{"count":2}'],
])("summarizes tool arguments %j", (args, expected) => {
  expect(summarizeToolArgs(args)).toBe(expected);
});

it("bounds a long summary", () => {
  const summary = summarizeToolArgs({ command: "x".repeat(10_000) });
  expect(summary).toHaveLength(160);
  expect(summary.endsWith("...")).toBe(true);
});

it("derives the tool state", () => {
  expect(toolState(undefined, true)).toBe("pending");
  expect(toolState(undefined, false)).toBe("no-result");
  expect(toolState(run("t", { running: true }), true)).toBe("running");
  expect(toolState(run("t"), true)).toBe("done");
  expect(toolState(run("t", { isError: true }), true)).toBe("failed");
});

it("sends when idle, steers when running, and otherwise keeps the text", () => {
  expect(promptCommand("hi", "idle")).toEqual({
    type: "prompt",
    message: "hi",
  });
  expect(promptCommand("hi", "running")).toEqual({
    type: "prompt",
    message: "hi",
    streamingBehavior: "steer",
  });
  expect(promptCommand(" \n", "idle")).toBeNull();
  expect(promptCommand("hi", "starting")).toBeNull();
  expect(promptCommand("hi", "exited")).toBeNull();
});

it.each([
  ["idle", false, false, "Ask Pi"],
  ["running", false, false, "Steer the current run"],
  ["starting", false, false, "Starting Pi"],
  ["starting", true, false, "Pi could not start"],
  ["exited", false, false, "Pi has exited"],
  ["idle", false, true, "Pi is waiting for your answer above"],
  ["running", false, true, "Pi is waiting for your answer above"],
  ["starting", false, true, "Pi is waiting for your answer above"],
  ["exited", false, true, "Pi has exited"],
] as const)(
  "names the prompt box for %s, start failed %s, question %s",
  (status, startFailed, question, text) => {
    expect(promptPlaceholder(status, startFailed, question)).toBe(text);
  },
);

it("maps prompt box keys to send and stop", () => {
  const key = (name: string, patch = {}) => ({
    key: name,
    shiftKey: false,
    isComposing: false,
    keyCode: 13,
    ...patch,
  });
  expect(promptKeyAction(key("Enter"), false)).toBe("send");
  expect(promptKeyAction(key("Enter"), true)).toBe("send");
  expect(promptKeyAction(key("Enter", { shiftKey: true }), false)).toBeNull();
  expect(
    promptKeyAction(key("Enter", { isComposing: true }), false),
  ).toBeNull();
  expect(promptKeyAction(key("Enter", { keyCode: 229 }), false)).toBeNull();
  expect(promptKeyAction(key("Escape"), true)).toBe("stop");
  expect(promptKeyAction(key("Escape"), false)).toBeNull();
  expect(
    promptKeyAction(key("Escape", { isComposing: true }), true),
  ).toBeNull();
});

it("clears the queue, then aborts, and returns the queued text", async () => {
  const sent: string[] = [];
  // Pi answers an abort only once idle; the text must not wait for that.
  const request = ((command) => {
    sent.push(command.type);
    return command.type === "clear_queue"
      ? Promise.resolve({ steering: ["a"], followUp: ["b"] })
      : new Promise(() => {});
  }) as PiRequest;
  await expect(stopRun(request, vi.fn())).resolves.toEqual({
    restored: ["a", "b"],
    error: null,
  });
  expect(sent).toEqual(["clear_queue", "abort"]);
  expect(restoreDraft(["a", "b"], "draft")).toBe("a\n\nb\n\ndraft");
  expect(restoreDraft(["a"], "")).toBe("a");
});

it("still aborts when the queue cannot be cleared, and reports both errors", async () => {
  const request = ((command) =>
    Promise.reject(new Error(`no ${command.type}`))) as PiRequest;
  const onAbortError = vi.fn();
  await expect(stopRun(request, onAbortError)).resolves.toEqual({
    restored: [],
    error: "no clear_queue",
  });
  await vi.waitFor(() => expect(onAbortError).toHaveBeenCalledWith("no abort"));
});

it("follows output until the user scrolls up, and again from the bottom", () => {
  const at = (scrollTop: number, scrollHeight = 1000) => ({
    scrollTop,
    scrollHeight,
    clientHeight: 200,
  });
  expect(followsOutput(true, 800, at(800))).toBe(true);
  // Output grew before the scroll event arrived.
  expect(followsOutput(true, 700, at(800, 1200))).toBe(true);
  expect(followsOutput(true, 800, at(790))).toBe(false);
  expect(followsOutput(false, 400, at(600))).toBe(false);
  expect(followsOutput(false, 600, at(790))).toBe(true);
  // Content shrank and the browser moved the view with it.
  expect(followsOutput(true, 800, at(500, 700))).toBe(true);
});

it("resumes a session only once Pi has saved it", () => {
  const state: PiConversation = { ...initialConversation, sessionId: "new" };
  expect(resumableSessionId(state, null)).toBeNull();
  expect(resumableSessionId(state, "old")).toBe("old");
  expect(resumableSessionId({ ...state, items: [user(1, "a")] }, null)).toBe(
    "new",
  );
});

it("keeps the exit when the startup requests fail because of it", () => {
  const failed = { type: "start_failed", error: "Pi exited" } as const;
  const exited = reduceSession(initialSession, {
    type: "events",
    events: [{ type: "client_exit", code: 1, stderrTail: "boom" }],
  });
  expect(reduceSession(exited, failed)).toBe(exited);
  expect(reduceSession(initialSession, failed).startError).toBe("Pi exited");
});

it("picks new warnings and errors only", () => {
  const list = (["info", "warning", "error"] as const).map((level, i) => ({
    id: `n${i}`,
    level,
    text: level,
  }));
  const ids = (last?: string) => newAlerts(list, last).map(({ id }) => id);
  expect(ids()).toEqual(["n1", "n2"]);
  expect(ids("n1")).toEqual(["n2"]);
  expect(ids("n2")).toEqual([]);
  expect(ids("dropped")).toEqual(["n1", "n2"]);
});

it("lets Enter accept a suggestion until the command is complete", () => {
  const key = (name: string, patch = {}) => ({
    key: name,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    ...patch,
  });
  expect(suggestionKeyAction(key("Enter"), false)).toBe("accept");
  expect(suggestionKeyAction(key("Enter"), true)).toBeNull();
  expect(suggestionKeyAction(key("Tab"), true)).toBe("accept");
  expect(suggestionKeyAction(key("Escape"), false)).toBe("close");
  expect(
    suggestionKeyAction(key("Enter", { shiftKey: true }), false),
  ).toBeNull();
  expect(
    suggestionKeyAction(key("Enter", { isComposing: true }), false),
  ).toBeNull();
});

it("grades usage at 70 and 90 percent", () => {
  expect([0, 69.9, 70, 89.9, 90, 100].map(usageLevel)).toEqual([
    "ok",
    "ok",
    "warning",
    "warning",
    "critical",
    "critical",
  ]);
});

it("grades each account limit and leaves other status texts whole", () => {
  expect(statusParts("0-claude-max", "5h 18% · wk 92%")).toEqual([
    { text: "5h " },
    { text: "18%", level: "ok" },
    { text: " · wk " },
    { text: "92%", level: "critical" },
  ]);
  expect(statusParts("other", "95% left")).toEqual([{ text: "95% left" }]);
});

it("picks the account limits from 70 percent on", () => {
  const key = "0-claude-max";
  expect(highQuotas(key, "5h 71% · wk 24% · opus 92%")).toBe(
    "5h 71% · opus 92%",
  );
  expect(highQuotas(key, "5h 18% · wk 24%")).toBe("");
  expect(highQuotas("other", "95% left")).toBe("");
});

it("gives no context figure that Pi did not report", () => {
  const stats = {
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    cost: 0,
  };
  expect(contextFigures(stats)).toBeNull();
  const contextUsage = { tokens: null, contextWindow: 200_000, percent: null };
  expect(contextFigures({ ...stats, contextUsage })).toEqual({
    percent: null,
    level: undefined,
    label: "Context used: Unknown until the next reply",
    parts: [
      { label: "Used", text: "Unknown until the next reply" },
      { label: "Capacity", text: "200,000" },
    ],
  });
});

it("puts a question before the work, and an exit before both", () => {
  const dialogs: PiConversation["dialogs"] = [
    { type: "extension_ui_request", id: "a", method: "input", title: "Name" },
  ];
  expect(sessionState({ status: "running", dialogs }, false, true)).toBe(
    "Needs an answer",
  );
  expect(sessionState({ status: "exited", dialogs }, false, false)).toBe(
    "Exited",
  );
  // A compaction runs while Pi is idle.
  expect(sessionState({ status: "idle", dialogs: [] }, false, true)).toBe(
    "Working",
  );
});
