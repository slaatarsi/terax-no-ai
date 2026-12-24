import { createContext } from "react";
import type {
  PiCommandItem,
  PiNoticeItem,
  PiSequenceItem,
  PiToolRun,
} from "./conversation";
import { toolOperation, toolPath, toolTexts } from "./toolDetails";
import { type PiPromptBlock, summarizeToolArgs, toolState } from "./view";

/** The "Show all work" setting: every step in the conversation, details open. */
export const PiExpandWorkContext = createContext(false);

type PiToolStep = {
  type: "tool";
  id: string;
  name: string;
  args: unknown;
  run: PiToolRun | undefined;
  pending: boolean;
};

export type PiActivityStep =
  | { type: "thinking"; id: string; text: string }
  | PiToolStep;

export type PiActivitySegment = {
  type: "activity";
  id: string;
  steps: PiActivityStep[];
  /** Pi is still adding steps. */
  active: boolean;
};

export type PiSegment =
  | PiActivitySegment
  | { type: "text"; id: string; text: string; streaming: boolean }
  | { type: "stopped"; id: string }
  | { type: "error"; id: string; text: string }
  | {
      type: "item";
      id: string;
      item: PiNoticeItem | PiCommandItem | PiSequenceItem;
    };

/** The block in reading order, with Pi's work between two texts as one segment. */
export function blockSegments(
  { items, runs }: PiPromptBlock,
  live: boolean,
): PiSegment[] {
  const segments: PiSegment[] = [];
  const addStep = (step: PiActivityStep) => {
    const last = segments[segments.length - 1];
    if (last?.type === "activity") last.steps.push(step);
    else {
      segments.push({
        type: "activity",
        id: step.id,
        steps: [step],
        active: false,
      });
    }
  };

  for (const item of items) {
    if (item.kind !== "assistant") {
      segments.push({ type: "item", id: String(item.id), item });
      continue;
    }
    const pending = live && (item.streaming || item.stopReason === "toolUse");
    item.blocks.forEach((part, index) => {
      // Pi only ever appends blocks, so the position identifies them.
      const id = `${item.id}-${index}`;
      if (part.type === "toolCall") {
        const { name, args } = part;
        addStep({ type: "tool", id, name, args, run: runs[part.id], pending });
      } else if (!part.text.trim()) {
        return;
      } else if (part.type === "thinking") {
        addStep({ type: "thinking", id, text: part.text });
      } else {
        segments.push({
          type: "text",
          id,
          text: part.text,
          streaming: item.streaming && index === item.blocks.length - 1,
        });
      }
    });
    const id = `${item.id}-end`;
    if (item.stopReason === "aborted") segments.push({ type: "stopped", id });
    else if (item.error) segments.push({ type: "error", id, text: item.error });
  }

  const last = segments[segments.length - 1];
  if (live && last?.type === "activity") last.active = true;
  return segments;
}

export type PiActivitySummary = {
  label: string;
  running: boolean;
  failed: number;
  /** Distinct paths, in the order Pi first changed them. */
  changedFiles: string[];
  /** Of all calls together; null while Pi works or if a call has none. */
  durationMs: number | null;
};

const SEARCH_TOOLS = new Set(["grep", "find", "ls"]);

export function summarizeActivity({
  steps,
  active,
}: Pick<PiActivitySegment, "steps" | "active">): PiActivitySummary {
  const read = new Set<string>();
  const changed = new Set<string>();
  let current: PiToolStep | undefined;
  let tools = 0;
  let failed = 0;
  let commands = 0;
  let searches = 0;
  let others = 0;
  let withoutResult = 0;
  let durationMs: number | null = 0;
  const names = new Set<string>();
  for (const step of steps) {
    if (step.type === "thinking") continue;
    tools++;
    names.add(step.name);
    const duration = step.run?.durationMs ?? null;
    durationMs =
      durationMs === null || duration === null ? null : durationMs + duration;
    const state = toolState(step.run, step.pending);
    if (state === "running" || state === "pending") current ??= step;
    if (state === "failed") failed++;
    const path = toolPath(step.name, step.args);
    if (state === "no-result") withoutResult++;
    else if (path !== null) {
      if (state === "done") (step.name === "read" ? read : changed).add(path);
    } else if (step.name === "bash") commands++;
    else if (SEARCH_TOOLS.has(step.name)) searches++;
    else others++;
  }

  const lastStep = steps[steps.length - 1];
  let label: string;
  if (current) label = stepLabel(current, active);
  else if (
    steps.length === 1 ||
    tools === 0 ||
    (active && lastStep.type === "thinking")
  ) {
    label = stepLabel(lastStep, active);
  } else {
    const sameTool = names.size === 1;
    const unnamed = withoutResult + (sameTool ? 0 : others);
    const counts = [
      read.size && `read ${count(read.size, "file")}`,
      changed.size && `changed ${count(changed.size, "file")}`,
      commands && `ran ${count(commands, "command")}`,
      searches && `searched ${count(searches, "time")}`,
      sameTool && others && `ran ${count(others, `${[...names][0]} call`)}`,
      unnamed < tools && unnamed && count(unnamed, "other call"),
    ].filter(Boolean);
    // Nothing left to count when, for example, every read or change failed.
    const text = counts.join(", ") || count(tools, "call");
    label = text[0].toUpperCase() + text.slice(1);
  }
  const running = active || current !== undefined;
  return {
    label,
    running,
    failed,
    changedFiles: [...changed],
    durationMs: running || tools === 0 ? null : durationMs,
  };
}

const MAX_FAILURES = 3;

export type PiFailedCall = {
  id: string;
  operation: string;
  target: string;
  /** The last line of the error that is not empty. */
  error: string;
};

/** The first failed calls, to read below a closed group. */
export function failedCalls(steps: PiActivityStep[]): PiFailedCall[] {
  return steps
    .filter(
      (step): step is PiToolStep =>
        step.type === "tool" && toolState(step.run, step.pending) === "failed",
    )
    .slice(0, MAX_FAILURES)
    .map(({ id, name, args, run }) => ({
      id,
      operation: toolOperation(name),
      target: toolTarget(name, args),
      // The output has no blank lines at its end.
      error: summarizeToolArgs(
        toolTexts(name, args, run).output.split("\n").pop(),
      ),
    }));
}

export function toolTarget(name: string, args: unknown): string {
  return toolPath(name, args) ?? summarizeToolArgs(args);
}

function stepLabel(step: PiActivityStep, active: boolean): string {
  if (step.type === "thinking") return active ? "Thinking" : "Thought";
  const { name, args } = step;
  return `${toolOperation(name)} ${toolTarget(name, args)}`.trim();
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}
