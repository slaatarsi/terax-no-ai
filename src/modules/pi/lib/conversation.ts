import { MCP_KEY, type PiMcpServer, parseMcpReport } from "./mcpServers";
import {
  MODELS_KEY,
  modelName,
  type PiModelOptions,
  parseModelOptions,
} from "./modelOptions";
import type {
  PiAssistantContent,
  PiAssistantDelta,
  PiAssistantMessage,
  PiCommandInfo,
  PiDialogRequest,
  PiExitInfo,
  PiImageContent,
  PiMessage,
  PiModel,
  PiNotifyLevel,
  PiRecord,
  PiResponse,
  PiSessionState,
  PiSessionStats,
  PiTextContent,
  PiToolResult,
  PiToolResultMessage,
  PiUiRequest,
  PiWidgetPlacement,
} from "./protocol";
import { type PiSequenceRun, parseSequence, SEQUENCE_KEY } from "./sequence";
import { type PiStartup, parseStartup, STARTUP_KEY } from "./startup";
import {
  type PiSubagentReport,
  parseSubagents,
  SUBAGENTS_KEY,
} from "./subagents";

export type PiBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  /** `args` is null until the call has been streamed completely. */
  | { type: "toolCall"; id: string; name: string; args: unknown };

export type PiUserItem = {
  kind: "user";
  id: number;
  text: string;
  /** Set if this is the prompt of a spec in a sequence run. */
  step?: { run: string; id: string; attempt: number };
};

export type PiAssistantItem = {
  kind: "assistant";
  id: number;
  /** The ID of the model that answered. */
  model?: string;
  blocks: PiBlock[];
  streaming: boolean;
  stopReason: string | null;
  error: string | null;
};

export type PiNoticeItem = {
  kind: "notice";
  id: number;
  notice: "error" | "compaction" | "retry";
  status: "active" | "done" | "failed";
  text: string;
};

/** An extension command that Pi handled without starting a run. */
export type PiCommandItem = {
  kind: "command";
  id: number;
  /** As typed. */
  text: string;
  output: string;
  /** It opened a screen or a dialog, or started a sequence. */
  interactive: boolean;
};

/** A run of the Pi Sequence extension. Each run has one item at most. */
export type PiSequenceItem = {
  kind: "sequence";
  id: number;
  run: PiSequenceRun;
};

export type PiItem =
  | PiUserItem
  | PiAssistantItem
  | PiNoticeItem
  | PiCommandItem
  | PiSequenceItem;

export type PiToolRun = {
  id: string;
  name: string;
  args: unknown;
  running: boolean;
  partialResult: PiToolResult | null;
  result: PiToolResult | null;
  isError: boolean;
  durationMs: number | null;
};

export type PiWidget = { lines: string[]; placement: PiWidgetPlacement };

export type PiNotification = {
  id: string;
  level: PiNotifyLevel;
  text: string;
};

export type PiConversation = {
  status: "starting" | "idle" | "running" | "exited";
  exit: PiExitInfo | null;
  items: PiItem[];
  nextItemId: number;
  /** Sent, but Pi has not said yet whether an extension handles them. */
  pendingCommands: { key: number; item: PiCommandItem }[];
  /** A tool call has no entry until it starts running. */
  tools: Record<string, PiToolRun>;
  steering: string[];
  followUp: string[];
  sessionId: string | null;
  sessionName: string | null;
  model: PiModel | null;
  /** Null until the helper extension reports them. */
  modelOptions: PiModelOptions | null;
  /** Null until the user's MCP adapter reports them. */
  mcp: { servers: PiMcpServer[] } | null;
  /** Terax runs commands of its own, whose `info` messages stay hidden. */
  mcpQuiet: boolean;
  thinkingLevel: string | null;
  stats: PiSessionStats | null;
  /** Null when Pi's settings hide it, or the helper extension is missing. */
  startup: PiStartup | null;
  /** The latest `info` notifications of this session outside a command. */
  startupNotices: string[];
  commands: PiCommandInfo[];
  dialogs: PiDialogRequest[];
  statusTexts: Record<string, string>;
  widgets: Record<string, PiWidget>;
  /** The background runs of the subagents extension; null without any. */
  subagents: PiSubagentReport | null;
  /** The latest text an extension wants in the prompt box. */
  editorText: { text: string } | null;
  /** The most recent ones only. */
  notifications: PiNotification[];
};

export type PiConversationEvent =
  | PiRecord
  | ({ type: "client_exit" } & PiExitInfo)
  /** The dialog was answered, or Pi resolved it by its own timeout. */
  | { type: "client_dialog_closed"; id: string }
  | { type: "client_screen_opened" }
  | { type: "client_command_sent"; key: number; text: string }
  | { type: "client_command_answered"; key: number; handled: boolean };

export const initialConversation: PiConversation = {
  status: "starting",
  exit: null,
  items: [],
  nextItemId: 1,
  pendingCommands: [],
  tools: {},
  steering: [],
  followUp: [],
  sessionId: null,
  sessionName: null,
  model: null,
  modelOptions: null,
  mcp: null,
  mcpQuiet: false,
  thinkingLevel: null,
  stats: null,
  startup: null,
  startupNotices: [],
  commands: [],
  dialogs: [],
  statusTexts: {},
  widgets: {},
  subagents: null,
  editorText: null,
  notifications: [],
};

/** The IDs of the models that answered, each once, in order. */
export function answeringModels(items: PiItem[]): string[] {
  const models = items.flatMap((item) =>
    item.kind === "assistant" && item.model ? [item.model] : [],
  );
  return [...new Set(models)];
}

/** The names of the known models by their IDs. */
export function modelNames({
  model,
  modelOptions,
}: Pick<PiConversation, "model" | "modelOptions">): Map<string, string> {
  const known = [...(model ? [model] : []), ...(modelOptions?.models ?? [])];
  return new Map(known.map((entry) => [entry.id, modelName(entry)]));
}

const MAX_NOTIFICATIONS = 50;
const MAX_STARTUP_NOTICES = 5;
const MAX_COMMAND_LINES = 400;

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const ANSI = new RegExp(
  [
    `${ESC}\\[[0-?]*[ -/]*[@-~]`,
    `${ESC}[\\]PX^_][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`,
    `${ESC}[ -/]*[0-~]`,
  ].join("|"),
  "g",
);

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

function contentText(
  content: string | (PiTextContent | PiImageContent)[],
): string {
  if (typeof content === "string") return content;
  return content
    .map((part) => (part.type === "text" ? part.text : "[image]"))
    .join("\n");
}

function toBlock(content: PiAssistantContent): PiBlock {
  switch (content.type) {
    case "text":
      return { type: "text", text: content.text };
    case "thinking":
      return { type: "thinking", text: content.thinking };
    case "toolCall":
      return {
        type: "toolCall",
        id: content.id,
        name: content.name,
        args: content.arguments,
      };
  }
}

function assistantItem(
  id: number,
  message: PiAssistantMessage,
  streaming: boolean,
): PiAssistantItem {
  return {
    kind: "assistant",
    id,
    model: message.model,
    blocks: message.content.map(toBlock),
    streaming,
    stopReason: streaming ? null : message.stopReason,
    error: message.errorMessage ?? null,
  };
}

function toItem(id: number, message: PiMessage): PiItem | null {
  switch (message.role) {
    case "user":
      return { kind: "user", id, text: contentText(message.content) };
    case "assistant":
      return assistantItem(id, message, false);
    case "compactionSummary":
      return {
        kind: "notice",
        id,
        notice: "compaction",
        status: "done",
        text: message.summary,
      };
    default:
      return null;
  }
}

function findLastIndex<T>(list: T[], match: (value: T) => boolean): number {
  let index = list.length - 1;
  while (index >= 0 && !match(list[index])) index--;
  return index;
}

function toolCallArgs(items: PiItem[], toolCallId: string): unknown {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind !== "assistant") continue;
    for (const block of item.blocks) {
      if (block.type === "toolCall" && block.id === toolCallId) {
        return block.args;
      }
    }
  }
  return null;
}

function finishedRun(
  message: PiToolResultMessage,
  items: PiItem[],
  previous: PiToolRun | undefined,
): PiToolRun {
  return {
    id: message.toolCallId,
    name: message.toolName,
    args: previous ? previous.args : toolCallArgs(items, message.toolCallId),
    running: false,
    partialResult: null,
    result: { content: message.content, details: message.details },
    isError: message.isError,
    durationMs: previous?.durationMs ?? null,
  };
}

function replaceAt<T>(list: T[], index: number, value: T): T[] {
  const next = list.slice();
  next[index] = value;
  return next;
}

function appendItem(
  state: PiConversation,
  create: (id: number) => PiItem | null,
): PiConversation {
  const item = create(state.nextItemId);
  if (!item) return state;
  return {
    ...state,
    items: [...state.items, item],
    nextItemId: state.nextItemId + 1,
  };
}

/** The command that output arriving now belongs to, if there is one. */
function updateCommand(
  state: PiConversation,
  update: (item: PiCommandItem) => PiCommandItem,
): PiConversation {
  const { pendingCommands, items } = state;
  const running = pendingCommands[pendingCommands.length - 1];
  if (running) {
    const next = { ...running, item: update(running.item) };
    return {
      ...state,
      pendingCommands: [...pendingCommands.slice(0, -1), next],
    };
  }
  const last = items[items.length - 1];
  return last?.kind === "command"
    ? { ...state, items: replaceAt(items, items.length - 1, update(last)) }
    : state;
}

function addOutput(item: PiCommandItem, text: string): PiCommandItem {
  const output = item.output ? `${item.output}\n${text}` : text;
  const lines = output.split(/\r?\n/);
  if (lines.length > MAX_COMMAND_LINES) {
    lines.splice(MAX_COMMAND_LINES - 1, lines.length, "(output shortened)");
  }
  return { ...item, output: lines.join("\n") };
}

const markInteractive = (item: PiCommandItem): PiCommandItem => ({
  ...item,
  interactive: true,
});

function answerCommand(
  state: PiConversation,
  key: number,
  handled: boolean,
): PiConversation {
  const pending = state.pendingCommands.find((command) => command.key === key);
  if (!pending) return state;
  const { item } = pending;
  // The ID dates from the sending, so whatever has a higher one came later.
  const before = state.items.filter(({ id }) => id < item.id);
  return {
    ...state,
    pendingCommands: state.pendingCommands.filter((c) => c !== pending),
    items: handled
      ? [...before, item, ...state.items.slice(before.length)]
      : state.items,
  };
}

const SEQUENCE_COMMAND = /^\/sequence(?=[\s-]|$)/;

/** Leaves only the prompt line of the command that started a sequence. */
function settleSequenceCommand(state: PiConversation): PiConversation {
  const settle = (item: PiCommandItem) =>
    SEQUENCE_COMMAND.test(item.text)
      ? { ...item, output: "", interactive: true }
      : item;
  const next = updateCommand(state, settle);
  const pending = next.pendingCommands[next.pendingCommands.length - 1];
  // Pi answers it only when the whole run is over.
  return pending && SEQUENCE_COMMAND.test(pending.item.text)
    ? answerCommand(next, pending.key, true)
    : next;
}

function putSequence(state: PiConversation, run: PiSequenceRun) {
  const index = state.items.findIndex(
    (item) => item.kind === "sequence" && item.run.id === run.id,
  );
  const old = state.items[index];
  if (
    old?.kind === "sequence" &&
    (run.status !== "running" || old.run.status === "running")
  ) {
    return { ...state, items: replaceAt(state.items, index, { ...old, run }) };
  }
  const items = state.items.filter((item) => item !== old);
  return appendItem(settleSequenceCommand({ ...state, items }), (id) => ({
    kind: "sequence",
    id,
    run,
  }));
}

/** The spec whose prompt arrives now, unless that prompt is already here. */
function promptedStep(items: PiItem[]): PiUserItem["step"] {
  for (const item of items) {
    if (item.kind !== "sequence") continue;
    const { run } = item;
    if (run.kind !== "specs" || run.status !== "running") continue;
    const running = run.steps.find(({ state }) => state === "running");
    if (!running) continue;
    const { id, attempts: attempt } = running;
    const known = items.some(
      (other) =>
        other.kind === "user" &&
        other.step?.run === run.id &&
        other.step.id === id &&
        other.step.attempt === attempt,
    );
    return known ? undefined : { run: run.id, id, attempt };
  }
  return undefined;
}

function setTool(state: PiConversation, run: PiToolRun): PiConversation {
  return { ...state, tools: { ...state.tools, [run.id]: run } };
}

/** Updates the active notice of this kind, or adds one. */
function putNotice(
  state: PiConversation,
  notice: PiNoticeItem["notice"],
  status: PiNoticeItem["status"],
  text: string,
): PiConversation {
  const index = activeNotice(state, notice);
  if (index < 0) {
    return appendItem(state, (id) => ({
      kind: "notice",
      id,
      notice,
      status,
      text,
    }));
  }
  const { id } = state.items[index];
  const item: PiNoticeItem = { kind: "notice", id, notice, status, text };
  return { ...state, items: replaceAt(state.items, index, item) };
}

function activeNotice(
  state: PiConversation,
  notice: PiNoticeItem["notice"],
): number {
  return findLastIndex(
    state.items,
    (item) =>
      item.kind === "notice" &&
      item.notice === notice &&
      item.status === "active",
  );
}

function finishRetry(state: PiConversation): PiConversation {
  const item = state.items[activeNotice(state, "retry")];
  return item?.kind === "notice"
    ? putNotice(state, "retry", "done", item.text)
    : state;
}

function streamingIndex(items: PiItem[]): number {
  return findLastIndex(
    items,
    (item) => item.kind === "assistant" && item.streaming,
  );
}

function nextBlock(
  block: PiBlock | undefined,
  delta: PiAssistantDelta,
): PiBlock | null {
  switch (delta.type) {
    case "text_start":
      return { type: "text", text: "" };
    case "thinking_start":
      return { type: "thinking", text: "" };
    case "text_delta":
    case "thinking_delta": {
      const type = delta.type === "text_delta" ? "text" : "thinking";
      const text = block?.type === type ? block.text : "";
      return { type, text: text + delta.delta };
    }
    case "text_end":
      return { type: "text", text: delta.content };
    case "thinking_end":
      return { type: "thinking", text: delta.content };
    case "toolcall_start":
      return {
        type: "toolCall",
        id: delta.id,
        name: delta.toolName,
        args: null,
      };
    case "toolcall_end":
      return toBlock(delta.toolCall);
    default:
      return null;
  }
}

function applyDelta(
  state: PiConversation,
  delta: PiAssistantDelta,
): PiConversation {
  const index = streamingIndex(state.items);
  const item = state.items[index];
  if (item?.kind !== "assistant") return state;
  // A gap would leave holes in the block list; message_end repairs it.
  if (delta.contentIndex > item.blocks.length) return state;
  const block = nextBlock(item.blocks[delta.contentIndex], delta);
  if (!block) return state;
  return {
    ...state,
    items: replaceAt(state.items, index, {
      ...item,
      blocks: replaceAt(item.blocks, delta.contentIndex, block),
    }),
  };
}

function endMessage(state: PiConversation, message: PiMessage): PiConversation {
  if (message.role === "toolResult") {
    const previous = state.tools[message.toolCallId];
    return setTool(state, finishedRun(message, state.items, previous));
  }
  if (message.role === "assistant") {
    const index = streamingIndex(state.items);
    if (index >= 0) {
      const item = assistantItem(state.items[index].id, message, false);
      return { ...state, items: replaceAt(state.items, index, item) };
    }
  }
  return appendItem(state, (id) => {
    const item = toItem(id, message);
    const step = item?.kind === "user" && promptedStep(state.items);
    return step ? { ...item, step } : item;
  });
}

function loadMessages(
  state: PiConversation,
  messages: PiMessage[],
): PiConversation {
  const items: PiItem[] = [];
  const tools: Record<string, PiToolRun> = {};
  let nextItemId = state.nextItemId;
  for (const message of messages) {
    if (message.role === "toolResult") {
      tools[message.toolCallId] = finishedRun(message, items, undefined);
      continue;
    }
    const item = toItem(nextItemId, message);
    if (!item) continue;
    items.push(item);
    nextItemId++;
  }
  // get_messages holds neither notices nor the message still being streamed.
  const kept = state.items.filter((item) =>
    item.kind === "notice"
      ? item.notice !== "compaction" || item.status === "active"
      : item.kind === "assistant" && item.streaming,
  );
  return {
    ...state,
    items: [...items, ...kept],
    nextItemId,
    tools: { ...tools, ...state.tools },
  };
}

function applyResponse(
  state: PiConversation,
  response: PiResponse,
): PiConversation {
  if (!response.success) return state;
  if (response.command === "get_messages") {
    const { messages } = response.data as { messages: PiMessage[] };
    return loadMessages(state, messages);
  }
  if (response.command === "get_state") {
    const data = response.data as PiSessionState;
    const ready = data.isStreaming ? "running" : "idle";
    return {
      ...state,
      status: state.status === "starting" ? ready : state.status,
      sessionId: data.sessionId,
      sessionName: data.sessionName ?? null,
      model: data.model ?? null,
      thinkingLevel: data.thinkingLevel,
    };
  }
  if (response.command === "get_session_stats") {
    return { ...state, stats: response.data as PiSessionStats };
  }
  if (response.command === "get_commands") {
    const { commands } = response.data as { commands: PiCommandInfo[] };
    return { ...state, commands };
  }
  if (response.command === "new_session") {
    if ((response.data as { cancelled: boolean }).cancelled) return state;
    return {
      ...state,
      items: [],
      pendingCommands: [],
      tools: {},
      steering: [],
      followUp: [],
      sessionName: null,
      stats: null,
    };
  }
  return state;
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

function addStartupNotice(state: PiConversation, text: string): PiConversation {
  if (state.pendingCommands.length > 0) return state;
  const others = state.startupNotices.filter((notice) => notice !== text);
  return {
    ...state,
    startupNotices: [...others, text].slice(-MAX_STARTUP_NOTICES),
  };
}

function applyUiRequest(
  state: PiConversation,
  request: PiUiRequest,
): PiConversation {
  switch (request.method) {
    case "select":
    case "confirm":
    case "input":
    case "editor":
      return updateCommand(
        { ...state, dialogs: [...state.dialogs, request] },
        markInteractive,
      );
    case "notify": {
      const notification: PiNotification = {
        id: request.id,
        level: request.notifyType ?? "info",
        text: stripAnsi(request.message),
      };
      const next = {
        ...state,
        notifications: [...state.notifications, notification].slice(
          -MAX_NOTIFICATIONS,
        ),
      };
      // Warnings and errors are shown as toasts.
      return notification.level === "info" && !state.mcpQuiet
        ? updateCommand(addStartupNotice(next, notification.text), (item) =>
            addOutput(item, notification.text),
          )
        : next;
    }
    case "setStatus": {
      const { statusKey: key, statusText } = request;
      const text = statusText == null ? undefined : stripAnsi(statusText);
      if (state.statusTexts[key] === text) return state;
      return {
        ...state,
        statusTexts:
          text === undefined
            ? without(state.statusTexts, key)
            : { ...state.statusTexts, [key]: text },
      };
    }
    case "setWidget": {
      const { widgetKey: key, widgetLines, widgetPlacement } = request;
      if (key === STARTUP_KEY) {
        const startup = parseStartup(widgetLines);
        // Without lines a session ended. The next one can notify before Pi
        // answers `new_session`, so that answer is too late to clear them.
        return widgetLines
          ? { ...state, startup }
          : { ...state, startup, startupNotices: [] };
      }
      if (key === MODELS_KEY) {
        const modelOptions = parseModelOptions(widgetLines);
        return modelOptions ? { ...state, modelOptions } : state;
      }
      if (key === MCP_KEY) {
        const report = parseMcpReport(widgetLines);
        if (!report) return state;
        return "quiet" in report
          ? { ...state, mcpQuiet: report.quiet }
          : { ...state, mcp: report };
      }
      if (key === SEQUENCE_KEY) {
        const run = parseSequence(widgetLines);
        return run ? putSequence(state, run) : state;
      }
      if (key === SUBAGENTS_KEY) {
        return { ...state, subagents: parseSubagents(widgetLines) };
      }
      if (!widgetLines) {
        return { ...state, widgets: without(state.widgets, key) };
      }
      const widget: PiWidget = {
        lines: widgetLines.map(stripAnsi),
        placement: widgetPlacement ?? "aboveEditor",
      };
      return { ...state, widgets: { ...state.widgets, [key]: widget } };
    }
    case "set_editor_text":
      // A new object each time: the same text can be set again.
      return { ...state, editorText: { text: request.text } };
    default:
      return state;
  }
}

function interruptedRun(run: PiSequenceRun): PiSequenceRun {
  return {
    ...run,
    status: "interrupted",
    steps: run.steps.map((step) =>
      step.state === "running" ? { ...step, state: "stopped" } : step,
    ),
  };
}

/** Nothing can finish after an exit, so nothing may stay in progress. */
function applyExit(state: PiConversation, exit: PiExitInfo): PiConversation {
  return {
    ...state,
    status: "exited",
    exit,
    mcpQuiet: false,
    dialogs: [],
    subagents: null,
    items: state.items.map((item) => {
      if (item.kind === "assistant" && item.streaming) {
        return { ...item, streaming: false };
      }
      if (item.kind === "notice" && item.status === "active") {
        return { ...item, status: "failed" };
      }
      if (item.kind === "sequence" && item.run.status === "running") {
        return { ...item, run: interruptedRun(item.run) };
      }
      return item;
    }),
    tools: Object.fromEntries(
      Object.entries(state.tools).map(([id, run]) => [
        id,
        run.running ? { ...run, running: false, isError: true } : run,
      ]),
    ),
  };
}

export function reduceConversation(
  state: PiConversation,
  event: PiConversationEvent,
): PiConversation {
  switch (event.type) {
    case "response":
      return applyResponse(state, event);
    case "extension_ui_request":
      return applyUiRequest(state, event);
    case "client_dialog_closed":
      return {
        ...state,
        dialogs: state.dialogs.filter((dialog) => dialog.id !== event.id),
      };
    case "client_screen_opened":
      return updateCommand(state, markInteractive);
    case "client_command_sent": {
      const item: PiCommandItem = {
        kind: "command",
        id: state.nextItemId,
        text: event.text,
        output: "",
        interactive: false,
      };
      return {
        ...state,
        nextItemId: state.nextItemId + 1,
        pendingCommands: [...state.pendingCommands, { key: event.key, item }],
      };
    }
    case "client_command_answered":
      return answerCommand(state, event.key, event.handled);
    case "client_exit":
      return applyExit(state, {
        code: event.code,
        stderrTail: event.stderrTail,
      });
    case "agent_start":
      return { ...state, status: "running" };
    case "agent_settled":
      return { ...state, status: "idle" };
    case "message_start": {
      const { message } = event;
      if (message.role !== "assistant") return state;
      return appendItem(state, (id) => assistantItem(id, message, true));
    }
    case "message_update":
      return applyDelta(state, event.assistantMessageEvent);
    case "message_end":
      return endMessage(state, event.message);
    case "tool_execution_start":
    case "tool_execution_update":
      return setTool(state, {
        id: event.toolCallId,
        name: event.toolName,
        args: event.args,
        running: true,
        partialResult:
          event.type === "tool_execution_update" ? event.partialResult : null,
        result: null,
        isError: false,
        durationMs: null,
      });
    case "tool_execution_end": {
      const previous = state.tools[event.toolCallId];
      return setTool(state, {
        id: event.toolCallId,
        name: event.toolName,
        args: previous
          ? previous.args
          : toolCallArgs(state.items, event.toolCallId),
        running: false,
        partialResult: null,
        result: event.result,
        isError: event.isError,
        durationMs: event.durationMs ?? null,
      });
    }
    case "queue_update":
      return { ...state, steering: event.steering, followUp: event.followUp };
    case "session_info_changed":
      return { ...state, sessionName: event.name ?? null };
    case "thinking_level_changed":
      return { ...state, thinkingLevel: event.level };
    case "compaction_start":
      return putNotice(state, "compaction", "active", "");
    case "compaction_end":
      return event.result
        ? putNotice(state, "compaction", "done", event.result.summary)
        : putNotice(
            state,
            "compaction",
            "failed",
            event.aborted
              ? "Compaction cancelled"
              : (event.errorMessage ?? "Compaction failed"),
          );
    case "auto_retry_start":
    case "summarization_retry_scheduled":
      return putNotice(
        state,
        "retry",
        "active",
        `Retry ${event.attempt} of ${event.maxAttempts}: ${event.errorMessage}`,
      );
    case "auto_retry_end":
      return event.success
        ? finishRetry(state)
        : putNotice(
            state,
            "retry",
            "failed",
            event.finalError ?? "Retry failed",
          );
    case "summarization_retry_finished":
      return finishRetry(state);
    case "extension_error":
      return putNotice(
        state,
        "error",
        "failed",
        `${event.extensionPath}: ${event.error}`,
      );
    default:
      return state;
  }
}
