import { type PiToolRun, stripAnsi } from "./conversation";
import type { PiImageContent } from "./protocol";

export type PiToolSection = {
  label: "Command" | "Content" | "Changes" | "Arguments" | "Output" | "Error";
  text: string;
  /** What was left out, if anything. */
  note: string | null;
};

export type PiToolDetails = {
  input: PiToolSection | null;
  output: PiToolSection | null;
};

type ToolInput = Pick<PiToolSection, "label" | "text">;

const MAX_LINES = 400;
const MAX_BYTES = 64 * 1024;

const encoder = new TextEncoder();

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

const OPERATIONS = new Map([
  ["read", "Read"],
  ["write", "Write"],
  ["edit", "Edit"],
  ["bash", "Run"],
  ["grep", "Search"],
  ["find", "Find"],
  ["ls", "List"],
]);

/** What a built-in tool does; any other tool keeps its name. */
export function toolOperation(name: string): string {
  return OPERATIONS.get(name) ?? name;
}

export function formatDuration(ms: number): string {
  if (Math.round(ms) < 1000) return `${Math.round(ms)}ms`;
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return `${tenths / 10}s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** The file a built-in tool works on. */
export function toolPath(name: string, args: unknown): string | null {
  if (name !== "read" && name !== "write" && name !== "edit") return null;
  const path = field(args, "path");
  return typeof path === "string" && path.trim() ? path : null;
}

function requestedChanges(args: unknown): string | null {
  const edits = field(args, "edits");
  if (!Array.isArray(edits)) return null;
  const lines: string[] = [];
  for (const edit of edits) {
    const oldText = field(edit, "oldText");
    const newText = field(edit, "newText");
    if (typeof oldText !== "string" || typeof newText !== "string") return null;
    lines.push(...oldText.split("\n").map((line) => `- ${line}`));
    lines.push(...newText.split("\n").map((line) => `+ ${line}`));
  }
  return lines.join("\n");
}

/** Null for a tool without arguments, or with nothing to add to its path. */
export function toolInput(
  name: string,
  args: unknown,
  result: unknown,
): ToolInput | null {
  if (name === "bash") {
    const command = field(args, "command");
    if (typeof command === "string") return { label: "Command", text: command };
  }
  if (toolPath(name, args) !== null) {
    if (name === "read") return null;
    if (name === "write") {
      const content = field(args, "content");
      if (typeof content === "string") {
        return { label: "Content", text: content };
      }
    }
    if (name === "edit") {
      const diff = field(field(result, "details"), "diff");
      const text = typeof diff === "string" ? diff : requestedChanges(args);
      if (text !== null) return { label: "Changes", text };
    }
  }
  if (args == null) return null;
  return { label: "Arguments", text: JSON.stringify(args, null, 2) };
}

export function resultText(result: unknown): string {
  const content = field(result, "content");
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      const text = field(part, "text");
      return typeof text === "string" ? text : "";
    })
    .filter(Boolean)
    .join("\n");
}

export function resultImages(result: unknown): PiImageContent[] {
  const content = field(result, "content");
  if (!Array.isArray(content)) return [];
  return content.filter(
    (part): part is PiImageContent =>
      field(part, "type") === "image" &&
      typeof field(part, "data") === "string" &&
      typeof field(part, "mimeType") === "string",
  );
}

export type PiDiffLineKind = "added" | "removed" | "context";

export function diffLineKind(line: string): PiDiffLineKind {
  if (line.startsWith("+")) return "added";
  return line.startsWith("-") ? "removed" : "context";
}

type Size = { lines: number; bytes: number };

function sizeOf(text: string): Size {
  if (!text) return { lines: 0, bytes: 0 };
  return {
    lines: text.split("\n").length,
    bytes: encoder.encode(text).length,
  };
}

export function limitText(
  text: string,
  max: Size,
  keep: "start" | "end",
): { text: string; note: string | null } {
  const total = sizeOf(text);
  const side = keep === "start" ? "first" : "last";
  const notes: string[] = [];
  let kept = text;
  if (total.lines > max.lines) {
    const lines = text.split("\n");
    kept = (
      keep === "start" ? lines.slice(0, max.lines) : lines.slice(-max.lines)
    ).join("\n");
    notes.push(`${max.lines} of ${total.lines} lines`);
  }
  const bytes = encoder.encode(kept);
  if (bytes.length > max.bytes) {
    // Neither end may split a character.
    let start = keep === "start" ? 0 : bytes.length - max.bytes;
    while ((bytes[start] & 0xc0) === 0x80) start++;
    let end = keep === "start" ? max.bytes : bytes.length;
    while ((bytes[end] & 0xc0) === 0x80) end--;
    kept = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      bytes.subarray(start, end),
    );
    notes.push(
      `${Math.floor(max.bytes / 1024)} of ${Math.ceil(total.bytes / 1024)} KiB`,
    );
  }
  return {
    text: kept,
    note: notes.length
      ? `Cut: showing the ${side} ${notes.join(", at most ")}`
      : null,
  };
}

/** What the other section does not need, but always at least half. */
function shareOfLimit(other: Size): Size {
  const share = (max: number, used: number) => Math.max(max / 2, max - used);
  return {
    lines: share(MAX_LINES, other.lines),
    bytes: share(MAX_BYTES, other.bytes),
  };
}

function plainText(text: string): string {
  return stripAnsi(text).replace(/\r\n?/g, "\n");
}

/** Input and output in full, for the clipboard. */
export function toolTexts(
  name: string,
  args: unknown,
  run: PiToolRun | undefined,
): { input: string; output: string } {
  const result = run?.result ?? run?.partialResult;
  return {
    input: plainText(toolInput(name, args, result)?.text ?? ""),
    output: plainText(resultText(result)).trimEnd(),
  };
}

export function toolDetails(
  name: string,
  args: unknown,
  run: PiToolRun | undefined,
): PiToolDetails {
  const input = toolInput(name, args, run?.result ?? run?.partialResult);
  const { input: inputText, output: outputText } = toolTexts(name, args, run);
  const inputMax = shareOfLimit(sizeOf(outputText));
  const outputMax = shareOfLimit(sizeOf(inputText));
  return {
    input:
      input && inputText
        ? { label: input.label, ...limitText(inputText, inputMax, "start") }
        : null,
    output: outputText
      ? {
          label: run?.isError ? "Error" : "Output",
          // Errors and the newest lines of a command are at the end.
          ...limitText(
            outputText,
            outputMax,
            name === "bash" ? "end" : "start",
          ),
        }
      : null,
  };
}
