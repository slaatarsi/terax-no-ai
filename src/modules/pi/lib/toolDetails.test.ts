import { describe, expect, it } from "vitest";
import type { PiToolRun } from "./conversation";
import {
  diffLineKind,
  formatDuration,
  limitText,
  resultImages,
  resultText,
  toolDetails,
  toolInput,
  toolOperation,
  toolPath,
  toolTexts,
} from "./toolDetails";

function run(patch: Partial<PiToolRun>): PiToolRun {
  return {
    id: "t",
    name: "bash",
    args: null,
    running: false,
    partialResult: null,
    result: null,
    isError: false,
    durationMs: null,
    ...patch,
  };
}
const text = (value: string) => ({
  content: [{ type: "text" as const, text: value }],
});
const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n");

describe("tool input", () => {
  const edits = [{ oldText: "a\nb", newText: "c" }];

  it("knows the built-in tools", () => {
    expect(toolInput("bash", { command: "ls" }, null)).toEqual({
      label: "Command",
      text: "ls",
    });
    expect(toolInput("read", { path: "a" }, null)).toBeNull();
    expect(toolInput("write", { path: "a", content: "x" }, null)).toEqual({
      label: "Content",
      text: "x",
    });
  });

  it("shows the requested edits until the result has a diff", () => {
    const args = { path: "a", edits };
    expect(toolInput("edit", args, null)).toEqual({
      label: "Changes",
      text: "- a\n- b\n+ c",
    });
    expect(
      toolInput("edit", args, { details: { diff: "-1 a\n+1 c" } }),
    ).toEqual({ label: "Changes", text: "-1 a\n+1 c" });
  });

  it.each([
    ["my_tool", { path: "a", content: "x" }],
    ["bash", { command: 5 }],
    ["read", { path: ["a"] }],
    ["write", { path: "a" }],
    ["edit", { path: "a", edits: "[]" }],
    ["edit", { path: "a", edits: [null] }],
    ["edit", "a string"],
  ])("shows other or malformed arguments of %s as JSON", (name, args) => {
    expect(toolInput(name, args, null)).toEqual({
      label: "Arguments",
      text: JSON.stringify(args, null, 2),
    });
  });

  it("has nothing for a call that is still being streamed", () => {
    expect(toolInput("bash", null, null)).toBeNull();
  });

  it("offers a file only for file tools with a path", () => {
    expect(toolPath("edit", { path: "a" })).toBe("a");
    expect(toolPath("my_tool", { path: "a" })).toBeNull();
    expect(toolPath("read", { path: " " })).toBeNull();
    expect(toolPath("read", null)).toBeNull();
  });
});

it("names the operation of Pi's own tools only", () => {
  const names = ["read", "write", "edit", "bash", "grep", "find", "ls"];
  expect(names.map(toolOperation)).toEqual([
    "Read",
    "Write",
    "Edit",
    "Run",
    "Search",
    "Find",
    "List",
  ]);
  expect(toolOperation("web_search")).toBe("web_search");
  expect(toolOperation("constructor")).toBe("constructor");
});

it.each([
  [0, "0ms"],
  [120, "120ms"],
  [999.6, "1s"],
  [1234, "1.2s"],
  [59_940, "59.9s"],
  [59_960, "1m 0s"],
  [125_000, "2m 5s"],
])("formats a duration of %d ms", (ms, expected) => {
  expect(formatDuration(ms)).toBe(expected);
});

it("reads diff lines", () => {
  expect(["+12 a", "- 3 b", " 4 +c", "   ...", ""].map(diffLineKind)).toEqual([
    "added",
    "removed",
    "context",
    "context",
    "context",
  ]);
});

it("reads results of any shape", () => {
  const image = { type: "image", data: "", mimeType: "image/png" };
  const mixed = {
    content: [...text("a").content, image, { type: "image" }, null, 3],
  };
  expect(resultText(mixed)).toBe("a");
  expect(resultImages(mixed)).toEqual([image]);
  for (const result of [null, undefined, "x", {}, { content: 4 }]) {
    expect(resultText(result)).toBe("");
    expect(resultImages(result)).toEqual([]);
  }
});

describe("limits", () => {
  const max = { lines: 3, bytes: 1024 };

  it("keeps short text as it is", () => {
    expect(limitText("a\nb", max, "start")).toEqual({
      text: "a\nb",
      note: null,
    });
  });

  it("cuts lines at either end", () => {
    expect(limitText(lines(5), max, "start")).toEqual({
      text: "line 1\nline 2\nline 3",
      note: "Cut: showing the first 3 of 5 lines",
    });
    expect(limitText(lines(5), max, "end")).toEqual({
      text: "line 3\nline 4\nline 5",
      note: "Cut: showing the last 3 of 5 lines",
    });
  });

  it("cuts bytes without splitting a character", () => {
    for (const keep of ["start", "end"] as const) {
      const cut = limitText("€".repeat(2000), max, keep);
      expect(cut.text).toBe("€".repeat(341));
      expect(cut.note).toContain("1 of 6 KiB");
    }
  });

  it("applies to a tool as a whole and keeps both sections", () => {
    const count = (value: string | undefined) => value?.split("\n").length;
    const both = toolDetails(
      "bash",
      { command: lines(900) },
      run({ result: text(lines(900)) }),
    );
    expect(count(both.input?.text)).toBe(200);
    expect(count(both.output?.text)).toBe(200);
    expect(
      toolTexts(
        "bash",
        { command: lines(900) },
        run({ result: text(lines(900)) }),
      ),
    ).toEqual({ input: lines(900), output: lines(900) });
    expect(both.output?.text).toContain("line 900");

    const output = toolDetails(
      "bash",
      { command: "ls" },
      run({ result: text(lines(900)) }),
    );
    expect(output.input?.note).toBeNull();
    expect(count(output.output?.text)).toBe(399);
  });
});

it("shows partial results without ANSI codes", () => {
  const esc = String.fromCharCode(27);
  const partialResult = text(`${esc}[31mred${esc}[0m\r\nnext\n`);
  const { output } = toolDetails(
    "x",
    {},
    run({ running: true, partialResult }),
  );
  expect(output?.text).toBe("red\nnext");
});
