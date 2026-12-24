import { describe, expect, it } from "vitest";
import {
  answeringModels,
  initialConversation,
  type PiConversation,
  type PiConversationEvent,
  reduceConversation,
} from "./conversation";
import type {
  PiAssistantContent,
  PiAssistantDelta,
  PiMessage,
} from "./protocol";

const run = (events: PiConversationEvent[], from = initialConversation) =>
  events.reduce(reduceConversation, from);

const user = (content: string): PiMessage => ({ role: "user", content });
const assistant = (
  content: PiAssistantContent[],
  stopReason = "stop",
  errorMessage?: string,
): PiMessage => ({ role: "assistant", content, stopReason, errorMessage });
const text = (value: string): PiAssistantContent => ({
  type: "text",
  text: value,
});
const toolCall: PiAssistantContent = {
  type: "toolCall",
  id: "c1",
  name: "bash",
  arguments: { command: "ls" },
};
const toolResult = (output: string, isError = false): PiMessage => ({
  role: "toolResult",
  toolCallId: "c1",
  toolName: "bash",
  content: [{ type: "text", text: output }],
  details: {},
  isError,
});

const start = (message: PiMessage): PiConversationEvent => ({
  type: "message_start",
  message,
});
const end = (message: PiMessage): PiConversationEvent => ({
  type: "message_end",
  message,
});
const delta = (
  assistantMessageEvent: PiAssistantDelta,
): PiConversationEvent => ({ type: "message_update", assistantMessageEvent });
const textDelta = (value: string, contentIndex = 0) =>
  delta({ type: "text_delta", contentIndex, delta: value });
const loaded = (messages: PiMessage[]): PiConversationEvent => ({
  type: "response",
  command: "get_messages",
  success: true,
  data: { messages },
});
const ui = (request: object) =>
  ({
    type: "extension_ui_request",
    id: "u1",
    ...request,
  }) as PiConversationEvent;

const last = (state: PiConversation) => state.items[state.items.length - 1];

const streaming: PiConversationEvent[] = [
  { type: "agent_start" },
  start(user("hi")),
  end(user("hi")),
  start(assistant([], "pending")),
];

describe("messages", () => {
  it("builds streamed text", () => {
    const state = run([
      ...streaming,
      delta({ type: "text_start", contentIndex: 0 }),
      textDelta("Hel"),
      textDelta("lo"),
    ]);
    expect(state.status).toBe("running");
    expect(state.items).toHaveLength(2);
    expect(state.items[0]).toMatchObject({ kind: "user", text: "hi" });
    expect(last(state)).toMatchObject({
      streaming: true,
      stopReason: null,
      blocks: [{ type: "text", text: "Hello" }],
    });
  });

  it("keeps thinking and text in order", () => {
    const state = run([
      ...streaming,
      delta({ type: "thinking_start", contentIndex: 0 }),
      delta({ type: "thinking_delta", contentIndex: 0, delta: "hm" }),
      delta({ type: "thinking_end", contentIndex: 0, content: "hmm" }),
      delta({ type: "text_start", contentIndex: 1 }),
      textDelta("Yes", 1),
      delta({ type: "text_end", contentIndex: 1, content: "Yes." }),
    ]);
    expect(last(state)).toMatchObject({
      blocks: [
        { type: "thinking", text: "hmm" },
        { type: "text", text: "Yes." },
      ],
    });
  });

  it("replaces the partial message with the final one", () => {
    const partial = run([...streaming, textDelta("Helo")]);
    const state = run([end(assistant([text("Hello")]))], partial);
    expect(state.items).toHaveLength(2);
    expect(last(state)).toMatchObject({
      id: last(partial).id,
      streaming: false,
      stopReason: "stop",
      blocks: [{ type: "text", text: "Hello" }],
    });
  });

  it("keeps the model of each answer, live and after loading", () => {
    const by = (model: string, stopReason = "stop"): PiMessage => ({
      role: "assistant",
      content: [text("Hi")],
      stopReason,
      model,
    });
    const live = run([end(by("one")), end(user("next")), start(by("two"))]);
    expect(answeringModels(live.items)).toEqual(["one", "two"]);
    const done = run([textDelta("!"), end(by("two"))], live);
    const resumed = run([
      loaded([by("one"), user("next"), by("two"), by("one")]),
    ]);
    for (const { items } of [done, resumed]) {
      expect(items[0]).toMatchObject({ model: "one" });
      expect(items[2]).toMatchObject({ model: "two" });
      expect(answeringModels(items)).toEqual(["one", "two"]);
    }
    expect(answeringModels(run([end(assistant([]))]).items)).toEqual([]);
  });

  it("leaves earlier items identical on a delta", () => {
    const before = run([
      end(user("one")),
      end(assistant([text("first")])),
      ...streaming,
    ]);
    const after = run([textDelta("x")], before);
    expect(after.items).not.toBe(before.items);
    for (let i = 0; i < before.items.length - 1; i++) {
      expect(after.items[i]).toBe(before.items[i]);
    }
    expect(last(after)).not.toBe(last(before));
  });

  it("ends an aborted run only when Pi settles", () => {
    const aborted = run([
      ...streaming,
      textDelta("par"),
      end(assistant([text("par")], "aborted", "Request was aborted")),
    ]);
    expect(aborted.status).toBe("running");
    expect(last(aborted)).toMatchObject({
      streaming: false,
      stopReason: "aborted",
      error: "Request was aborted",
    });
    const settled = run([{ type: "agent_settled", aborted: true }], aborted);
    expect(settled.status).toBe("idle");
  });
});

describe("tools", () => {
  const started = run([
    ...streaming,
    delta({
      type: "toolcall_start",
      contentIndex: 0,
      id: "c1",
      toolName: "bash",
    }),
    delta({ type: "toolcall_delta", contentIndex: 0, delta: '{"comm' }),
    delta({ type: "toolcall_end", contentIndex: 0, toolCall }),
    end(assistant([toolCall], "toolUse")),
    {
      type: "tool_execution_start",
      toolCallId: "c1",
      toolName: "bash",
      args: { command: "ls" },
    },
  ]);
  const finish = (output: string, isError: boolean) =>
    run(
      [
        {
          type: "tool_execution_end",
          toolCallId: "c1",
          toolName: "bash",
          result: { content: [{ type: "text", text: output }], details: {} },
          isError,
          durationMs: 12,
        },
        start(toolResult(output, isError)),
        end(toolResult(output, isError)),
      ],
      started,
    );

  it("tracks a call from start to end", () => {
    expect(last(started)).toMatchObject({
      blocks: [
        { type: "toolCall", id: "c1", name: "bash", args: { command: "ls" } },
      ],
    });
    expect(started.tools.c1).toMatchObject({ running: true, result: null });

    const partialResult = { content: [{ type: "text" as const, text: "a" }] };
    const updated = run(
      [
        {
          type: "tool_execution_update",
          toolCallId: "c1",
          toolName: "bash",
          args: { command: "ls" },
          partialResult,
        },
      ],
      started,
    );
    expect(updated.tools.c1.partialResult).toBe(partialResult);
    expect(updated.items).toBe(started.items);

    expect(finish("a b", false).tools.c1).toEqual({
      id: "c1",
      name: "bash",
      args: { command: "ls" },
      running: false,
      partialResult: null,
      result: { content: [{ type: "text", text: "a b" }], details: {} },
      isError: false,
      durationMs: 12,
    });
  });

  it("flags a failed tool", () => {
    const state = finish("denied", true);
    expect(state.tools.c1).toMatchObject({ running: false, isError: true });
    expect(state.items).toHaveLength(2);
  });

  it("gives a resumed session the items of a live one", () => {
    const live = run(
      [
        start(assistant([], "pending")),
        textDelta("Done"),
        end(assistant([text("Done")])),
      ],
      finish("a b", false),
    );
    const resumed = run([
      loaded([
        user("hi"),
        assistant([toolCall], "toolUse"),
        toolResult("a b"),
        assistant([text("Done")]),
      ]),
    ]);
    expect(resumed.items).toEqual(live.items);
    expect(resumed.tools).toEqual({
      c1: { ...live.tools.c1, durationMs: null },
    });
  });
});

describe("resume", () => {
  it("keeps what the response cannot contain", () => {
    const before = run([
      { type: "extension_error", extensionPath: "ext.ts", error: "boom" },
      ...streaming,
      textDelta("par"),
    ]);
    const state = run([loaded([user("old"), user("hi")])], before);
    expect(state.items).toMatchObject([
      { kind: "user", text: "old" },
      { kind: "user", text: "hi" },
      { kind: "notice", notice: "error", text: "ext.ts: boom" },
      { kind: "assistant", streaming: true },
    ]);
    expect(new Set(state.items.map((item) => item.id)).size).toBe(4);
    expect(last(run([textDelta("t")], state))).toMatchObject({
      blocks: [{ type: "text", text: "part" }],
    });
  });

  it("shows compaction, image and unknown messages", () => {
    const state = run([
      loaded([
        { role: "compactionSummary", summary: "earlier work" },
        { role: "custom" },
        {
          role: "user",
          content: [
            { type: "text", text: "look" },
            { type: "image", data: "", mimeType: "image/png" },
          ],
        },
      ]),
    ]);
    expect(state.items).toMatchObject([
      { kind: "notice", notice: "compaction", text: "earlier work" },
      { kind: "user", text: "look\n[image]" },
    ]);
  });
});

describe("notices", () => {
  it("shows a retry that then succeeds", () => {
    const retrying = run([
      ...streaming,
      end(assistant([], "error", "529 overloaded")),
      {
        type: "auto_retry_start",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 2000,
        errorMessage: "529 overloaded",
      },
    ]);
    expect(retrying.status).toBe("running");
    expect(last(retrying)).toMatchObject({
      notice: "retry",
      status: "active",
      text: "Retry 1 of 3: 529 overloaded",
    });

    const state = run(
      [
        start(assistant([], "pending")),
        textDelta("ok"),
        end(assistant([text("ok")])),
        { type: "auto_retry_end", success: true },
        { type: "agent_settled", aborted: false },
      ],
      retrying,
    );
    expect(state.status).toBe("idle");
    expect(state.items.slice(1)).toMatchObject([
      { kind: "assistant", error: "529 overloaded" },
      { kind: "notice", notice: "retry", status: "done" },
      { kind: "assistant", error: null, blocks: [{ text: "ok" }] },
    ]);
  });

  it("reports a retry and a compaction that fail", () => {
    const state = run([
      { type: "auto_retry_end", success: false, finalError: "gave up" },
      { type: "compaction_start" },
      { type: "compaction_end", aborted: false, errorMessage: "too long" },
    ]);
    expect(state.items).toMatchObject([
      { notice: "retry", status: "failed", text: "gave up" },
      { notice: "compaction", status: "failed", text: "too long" },
    ]);
  });
});

describe("session state", () => {
  it("replaces the queues", () => {
    const state = run([
      { type: "queue_update", steering: ["a", "b"], followUp: ["c"] },
      { type: "queue_update", steering: ["b"], followUp: [] },
    ]);
    expect(state).toMatchObject({ steering: ["b"], followUp: [] });
  });

  it("ignores unknown events", () => {
    const state = run(streaming);
    for (const type of ["entry_appended", "turn_start", "agent_end"]) {
      const event = { type } as unknown as PiConversationEvent;
      expect(reduceConversation(state, event)).toBe(state);
    }
  });

  it("becomes idle once the state is known", () => {
    const state = run([
      {
        type: "response",
        command: "get_state",
        success: true,
        data: {
          model: { id: "opus", name: "Opus" },
          thinkingLevel: "medium",
          isStreaming: false,
          sessionId: "s1",
        },
      },
      { type: "session_info_changed", name: "my work" },
      { type: "thinking_level_changed", level: "high" },
    ]);
    expect(state).toMatchObject({
      status: "idle",
      sessionId: "s1",
      sessionName: "my work",
      model: { id: "opus", name: "Opus" },
      thinkingLevel: "high",
    });
  });

  it("leaves nothing in progress after an exit", () => {
    const state = run([
      ...streaming,
      {
        type: "tool_execution_start",
        toolCallId: "c1",
        toolName: "bash",
        args: {},
      },
      { type: "compaction_start" },
      ui({ method: "input", title: "Name?" }),
      { type: "client_exit", code: 1, stderrTail: "boom" },
    ]);
    expect(state).toMatchObject({
      status: "exited",
      exit: { code: 1, stderrTail: "boom" },
      dialogs: [],
      tools: { c1: { running: false, isError: true } },
    });
    expect(state.items.slice(1)).toMatchObject([
      { kind: "assistant", streaming: false },
      { kind: "notice", status: "failed" },
    ]);
  });
});

describe("extension UI", () => {
  it("keeps dialogs in order until they are closed", () => {
    const state = run([
      ui({ id: "a", method: "confirm", title: "A?", message: "" }),
      ui({ id: "b", method: "select", title: "B?", options: ["x"] }),
    ]);
    expect(state.dialogs.map((d) => d.id)).toEqual(["a", "b"]);
    const closed = run([{ type: "client_dialog_closed", id: "a" }], state);
    expect(closed.dialogs.map((d) => d.id)).toEqual(["b"]);
  });

  it("keeps the latest text for the prompt box", () => {
    const set = (text: string) => ui({ method: "set_editor_text", text });
    expect(run([set("a"), set("b")]).editorText).toEqual({ text: "b" });
  });

  it("removes ANSI codes from status, widget and notification text", () => {
    const state = run([
      ui({
        method: "setStatus",
        statusKey: "s",
        statusText: "\u001b[38;5;2mready\u001b[0m",
      }),
      ui({
        method: "setWidget",
        widgetKey: "w",
        widgetLines: ["\u001b[1mbold\u001b[22m", "plain [1m]"],
      }),
      ui({
        method: "notify",
        message: "\u001b]8;;https://x.dev\u0007link\u001b]8;;\u001b\\",
      }),
    ]);
    expect(state.statusTexts).toEqual({ s: "ready" });
    expect(state.widgets).toEqual({
      w: { lines: ["bold", "plain [1m]"], placement: "aboveEditor" },
    });
    expect(state.notifications).toEqual([
      { id: "u1", level: "info", text: "link" },
    ]);

    const cleared = run(
      [
        ui({ method: "setStatus", statusKey: "s" }),
        ui({ method: "setWidget", widgetKey: "w" }),
      ],
      state,
    );
    expect(cleared).toMatchObject({ statusTexts: {}, widgets: {} });
  });
});

describe("startup recap", () => {
  const widget = (line: string) =>
    ui({
      method: "setWidget",
      widgetKey: "terax:startup",
      widgetLines: [line],
    });

  it("reads what the helper reports, without showing a widget", () => {
    const state = run([
      widget('{"version":"1.0.0","models":["m"],"context":[1,"A.md"]}'),
    ]);
    expect(state.widgets).toEqual({});
    expect(state.startup).toEqual({
      version: "1.0.0",
      models: ["m"],
      context: ["A.md"],
      extensions: [],
    });
    for (const line of ["", "null", "{}"]) {
      expect(run([widget(line)]).startup).toBeNull();
    }
  });

  it("keeps the notices of a new session, which come before the answer", () => {
    const notify = (message: string) => ui({ method: "notify", message });
    const state = run([notify("a"), notify("b"), notify("a")]);
    expect(state.startupNotices).toEqual(["b", "a"]);
    const fresh = run(
      [
        ui({ method: "setWidget", widgetKey: "terax:startup" }),
        notify("c"),
        {
          type: "response",
          command: "new_session",
          success: true,
          data: { cancelled: false },
        },
      ],
      state,
    );
    expect(fresh.startupNotices).toEqual(["c"]);
  });
});

describe("MCP servers", () => {
  const report = (value: object) =>
    ui({
      method: "setWidget",
      widgetKey: "terax:mcp",
      widgetLines: [JSON.stringify(value)],
    });
  const notify = (message: string, notifyType?: string) =>
    ui({ method: "notify", message, notifyType });
  const sent: PiConversationEvent = {
    type: "client_command_sent",
    key: 1,
    text: "/mcp",
  };
  const answered: PiConversationEvent = {
    type: "client_command_answered",
    key: 1,
    handled: true,
  };
  const quiet = report({ quiet: true });

  it("stores them without a widget, also for a new session", () => {
    const server = { name: "a", status: "cached", toolCount: 2, reason: null };
    const state = run([
      report({ servers: [server] }),
      report({}),
      {
        type: "response",
        command: "new_session",
        success: true,
        data: { cancelled: false },
      },
    ]);
    expect(state.mcp).toEqual({ servers: [server] });
    expect(state.widgets).toEqual({});
  });

  it("hides info messages while quiet, but no warnings and errors", () => {
    const during = [
      quiet,
      notify("hidden"),
      notify("careful", "warning"),
      notify("broken", "error"),
      report({ quiet: false }),
    ];
    expect(run([...during, notify("shown")]).startupNotices).toEqual(["shown"]);
    for (const events of [
      [sent, answered, ...during, notify("shown")],
      [sent, ...during, notify("shown"), answered],
    ]) {
      const state = run(events);
      expect(state.items).toMatchObject([{ kind: "command", output: "shown" }]);
      expect(state.notifications.map(({ level }) => level)).toEqual(
        expect.arrayContaining(["warning", "error"]),
      );
    }
  });

  it("is no longer quiet after an exit", () => {
    const exit = { type: "client_exit", code: 1, stderrTail: "" } as const;
    expect(run([quiet]).mcpQuiet).toBe(true);
    expect(run([quiet, exit]).mcpQuiet).toBe(false);
  });
});

it("empties the conversation for a new session unless it was cancelled", () => {
  const before: PiConversation = {
    ...initialConversation,
    status: "idle",
    sessionName: "Old",
    items: [{ kind: "user", id: 1, text: "hi" }],
    nextItemId: 2,
  };
  const respond = (cancelled: boolean) =>
    reduceConversation(before, {
      type: "response",
      command: "new_session",
      success: true,
      data: { cancelled },
    });
  expect(respond(true)).toBe(before);
  expect(respond(false)).toMatchObject({
    items: [],
    sessionName: null,
    nextItemId: 2,
  });
});

describe("extension commands", () => {
  const send = (key = 1, value = "/mcp"): PiConversationEvent => ({
    type: "client_command_sent",
    key,
    text: value,
  });
  const answer = (handled = true, key = 1): PiConversationEvent => ({
    type: "client_command_answered",
    key,
    handled,
  });
  const notify = (message: string, notifyType?: string) =>
    ui({ method: "notify", message, notifyType });
  const command = (output: string, interactive = false) => ({
    kind: "command",
    text: "/mcp",
    output,
    interactive,
  });

  it("collects output during and after the command", () => {
    const events = [send(), notify("\u001b[1mone\u001b[0m\r\ntwo", "info")];
    expect(run(events).items).toEqual([]);
    expect(run([...events, answer(), notify("three")]).items).toMatchObject([
      command("one\ntwo\nthree"),
    ]);
  });

  it("leaves a command without output empty", () => {
    expect(run([send(), answer()]).items).toMatchObject([command("")]);
  });

  it("keeps warnings and errors out of the output", () => {
    const state = run([
      send(),
      notify("careful", "warning"),
      answer(),
      notify("broken", "error"),
    ]);
    expect(state.items).toMatchObject([command("")]);
    expect(state.notifications).toHaveLength(2);
  });

  it("hides info messages at startup and after a later prompt", () => {
    const state = run([
      notify("hello"),
      send(),
      answer(),
      end(user("hi")),
      notify("late"),
    ]);
    expect(state.items).toMatchObject([
      command(""),
      { kind: "user", text: "hi" },
    ]);
  });

  it("puts a command before what arrived while it ran", () => {
    const state = run([
      end(user("before")),
      send(1),
      end(user("during")),
      send(2),
      answer(true, 1),
      answer(true, 2),
    ]);
    expect(state.items.map(({ kind }) => kind)).toEqual([
      "user",
      "command",
      "user",
      "command",
    ]);
  });

  it("adds nothing for a prompt template", () => {
    const state = run([
      send(1, "/review"),
      notify("loading"),
      answer(false),
      end(user("Review this")),
    ]);
    expect(state.items).toMatchObject([{ kind: "user", text: "Review this" }]);
    expect(state.pendingCommands).toEqual([]);
  });

  it("notes a dialog or a screen, during or after the command", () => {
    const dialog = ui({ method: "input", title: "Name?" });
    const screen: PiConversationEvent = { type: "client_screen_opened" };
    for (const event of [dialog, screen]) {
      for (const events of [
        [send(), event, answer()],
        [send(), answer(), event],
      ])
        expect(run(events).items).toMatchObject([command("", true)]);
    }
  });

  it("limits the output to 400 lines", () => {
    const lines = Array.from({ length: 401 }, (_, i) => `line ${i + 1}`);
    const output = (events: PiConversationEvent[]) => {
      const item = last(run([send(), ...events, answer()]));
      return item.kind === "command" ? item.output.split("\n") : [];
    };
    const full = lines.slice(0, 400);
    expect(output([notify(full.join("\n"))])).toEqual(full);
    const cut = [...lines.slice(0, 399), "(output shortened)"];
    expect(output([notify(lines.join("\n"))])).toEqual(cut);
    expect(output([notify(lines.join("\n")), notify("more")])).toEqual(cut);
  });

  it("forgets finished and running commands with a new session", () => {
    const state = run([
      send(1),
      answer(true, 1),
      send(2),
      {
        type: "response",
        command: "new_session",
        success: true,
        data: { cancelled: false },
      },
      answer(true, 2),
      notify("late"),
    ]);
    expect(state.items).toEqual([]);
  });
});

describe("sequence runs", () => {
  const send = (value: string, key = 1): PiConversationEvent => ({
    type: "client_command_sent",
    key,
    text: value,
  });
  const answer = (key = 1): PiConversationEvent => ({
    type: "client_command_answered",
    key,
    handled: true,
  });
  const notify = (message: string) => ui({ method: "notify", message });
  const report = (status: string, steps: [string, number][], kind = "specs") =>
    ui({
      method: "setWidget",
      widgetKey: "terax:sequence",
      widgetLines: [
        JSON.stringify({
          id: "r1",
          kind,
          template: "implement",
          status,
          steps: steps.map(([step, attempts], i) => ({
            id: `0${i + 1}`,
            status: step,
            attempts,
          })),
        }),
      ],
    });
  const started = [
    send("/sequence /implement specs"),
    notify("Starting 2 specs"),
    report("running", [
      ["running", 1],
      ["pending", 0],
    ]),
  ];
  const prompt = (value = "/sequence /implement specs") => ({
    kind: "command",
    text: value,
    output: "",
    interactive: true,
  });
  const sequence = (status: string) => ({ kind: "sequence", run: { status } });

  it("shows a run while Pi still works on the command", () => {
    const state = run(started);
    expect(state.items).toMatchObject([prompt(), sequence("running")]);
    expect(state.widgets).toEqual({});
    const late = run([notify("MCP: disabled"), answer()], state);
    expect(late.items).toEqual(state.items);
  });

  it("takes the output of a command that was answered before the report", () => {
    const state = run([
      send("/sequence /implement specs --parallel"),
      notify("Starting 2 lanes"),
      answer(),
      report("running", [["running", 0]], "lanes"),
      notify("MCP: disabled"),
    ]);
    expect(state.items).toMatchObject([
      prompt("/sequence /implement specs --parallel"),
      sequence("running"),
    ]);
  });

  it("leaves other commands and malformed reports alone", () => {
    const other = [send("/sequencer"), notify("text"), answer()];
    const before = run(other);
    const malformed = ui({
      method: "setWidget",
      widgetKey: "terax:sequence",
      widgetLines: ["{}"],
    });
    expect(run([malformed], before)).toBe(before);
    expect(run([started[2]], before).items).toMatchObject([
      { text: "/sequencer", output: "text", interactive: false },
      sequence("running"),
    ]);
    const list = [send("/sequence x --dry-run"), notify("list"), answer()];
    expect(run(list).items).toMatchObject([{ output: "list" }]);
  });

  it("updates a run in place", () => {
    const state = run([
      ...started,
      end(user("Do 01")),
      report("failed", [
        ["failed", 1],
        ["pending", 0],
      ]),
    ]);
    expect(state.items).toMatchObject([
      prompt(),
      sequence("failed"),
      { kind: "user" },
    ]);
  });

  it("moves a retried run below the latest command", () => {
    const state = run([
      ...started,
      end(user("Do 01")),
      report("failed", [["failed", 1]]),
      answer(),
      send("/sequence-retry", 2),
      report("running", [["running", 2]]),
      end(user("Do 01")),
    ]);
    expect(state.items).toMatchObject([
      prompt(),
      { kind: "user", step: { run: "r1", id: "01", attempt: 1 } },
      prompt("/sequence-retry"),
      sequence("running"),
      { kind: "user", step: { run: "r1", id: "01", attempt: 2 } },
    ]);
  });

  it("tags only the prompt of each spec", () => {
    const state = run([
      end(user("before")),
      ...started,
      end(user("Do 01")),
      end(user("Also this")),
      report("running", [
        ["completed", 1],
        ["running", 1],
      ]),
      end(user("Do 02")),
      report("completed", [
        ["completed", 1],
        ["completed", 1],
      ]),
      end(user("after")),
    ]);
    const steps = state.items.flatMap((item) =>
      item.kind === "user" ? [item.step?.id] : [],
    );
    expect(steps).toEqual([undefined, "01", undefined, "02", undefined]);
  });

  it("tags no prompt while lanes run elsewhere", () => {
    const state = run([
      report("running", [["running", 0]], "lanes"),
      end(user("hi")),
    ]);
    expect(last(state)).not.toHaveProperty("step");
  });

  it("interrupts a run when Pi exits", () => {
    const exit: PiConversationEvent = {
      type: "client_exit",
      code: 1,
      stderrTail: "",
    };
    expect(last(run([...started, exit]))).toMatchObject({
      run: {
        status: "interrupted",
        steps: [{ state: "stopped" }, { state: "waiting" }],
      },
    });
    const done = run([...started, report("completed", [["completed", 1]])]);
    expect(run([exit], done).items).toEqual(done.items);
  });
});
