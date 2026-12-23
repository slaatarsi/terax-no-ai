import { createContext } from "react";
import type {
  PiCommandItem,
  PiNoticeItem,
  PiSequenceItem,
  PiToolRun,
} from "./conversation";
import { toolPath } from "./toolDetails";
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
};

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
  let others = 0;
  for (const step of steps) {
    if (step.type === "thinking") continue;
    tools++;
    const state = toolState(step.run, step.pending);
    if (state === "running") current ??= step;
    if (state === "failed") failed++;
    const path = toolPath(step.name, step.args);
    if (path !== null) {
      if (state === "done") (step.name === "read" ? read : changed).add(path);
    } else if (step.name === "bash") commands++;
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
    const counts = [
      read.size && `read ${count(read.size, "file")}`,
      changed.size && `changed ${count(changed.size, "file")}`,
      commands && `ran ${count(commands, "command")}`,
      others && count(others, "other call"),
    ].filter(Boolean);
    // Nothing left to count when every read or change failed.
    const text = counts.join(", ") || count(tools, "call");
    label = text[0].toUpperCase() + text.slice(1);
  }
  return {
    label,
    running: active || current !== undefined,
    failed,
    changedFiles: [...changed],
  };
}

function stepLabel(step: PiActivityStep, active: boolean): string {
  if (step.type === "thinking") return active ? "Thinking" : "Thought";
  const { name, args } = step;
  return `${name} ${toolPath(name, args) ?? summarizeToolArgs(args)}`.trim();
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}
