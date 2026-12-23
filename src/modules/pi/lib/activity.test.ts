import { expect, it } from "vitest";
import {
  blockSegments,
  type PiActivitySegment,
  summarizeActivity,
} from "./activity";
import type {
  PiAssistantItem,
  PiBlock,
  PiItem,
  PiToolRun,
} from "./conversation";
import { groupPromptBlocks } from "./view";

type Call = { name: string; args?: unknown; run?: Partial<PiToolRun> | null };

const tools: Record<string, PiToolRun> = {};
let nextId = 0;

function call({ name, args = {}, run = {} }: Call): PiBlock {
  const id = `t${nextId++}`;
  if (run) {
    tools[id] = {
      id,
      name,
      args,
      running: false,
      partialResult: null,
      result: null,
      isError: false,
      durationMs: 1,
      ...run,
    };
  }
  return { type: "toolCall", id, name, args };
}
const file = (name: string, path: string, run?: Call["run"]) =>
  call({ name, args: { path }, run });
const bash = (command: string, run?: Call["run"]) =>
  call({ name: "bash", args: { command }, run });
const text = (value: string): PiBlock => ({ type: "text", text: value });
const thinking = (value: string): PiBlock => ({
  type: "thinking",
  text: value,
});

function turn(
  id: number,
  blocks: PiBlock[],
  patch: Partial<PiAssistantItem> = {},
): PiAssistantItem {
  return {
    kind: "assistant",
    id,
    blocks,
    streaming: false,
    stopReason: "toolUse",
    error: null,
    ...patch,
  };
}

const segments = (items: PiItem[], live = false) =>
  blockSegments(groupPromptBlocks(items, tools)[0], live);

function summary(blocks: PiBlock[], live = false) {
  const [first] = segments([turn(1, blocks)], live);
  return summarizeActivity(first as PiActivitySegment);
}

it("merges work across turns and ignores blank parts", () => {
  const result = segments([
    turn(1, [thinking(" "), thinking("plan"), file("read", "a")]),
    turn(2, [text("\n"), file("read", "b")]),
    turn(3, [bash("ls")]),
  ]);
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({ type: "activity", id: "1-1" });
  expect((result[0] as PiActivitySegment).steps).toHaveLength(4);
});

it("keeps everything else in place between the groups", () => {
  const result = segments([
    turn(1, [bash("ls"), text("Found it"), bash("pwd")]),
    { kind: "notice", id: 2, notice: "retry", status: "done", text: "Retry" },
    turn(3, [bash("ls")], { stopReason: "error", error: "Overloaded" }),
    turn(4, [bash("ls", null)], { stopReason: "aborted", error: "Aborted" }),
  ]);
  expect(result.map(({ type }) => type)).toEqual([
    "activity",
    "text",
    "activity",
    "item",
    "activity",
    "error",
    "activity",
    "stopped",
  ]);
  expect(new Set(result.map(({ id }) => id)).size).toBe(result.length);
});

it("keeps the ID of a group while Pi appends steps", () => {
  const first = turn(1, [bash("ls")]);
  const [before] = segments([first], true);
  const [after] = segments([first, turn(2, [bash("pwd")])], true);
  expect(after.id).toBe(before.id);
});

it("streams only the last part and marks only the last group active", () => {
  const items = [
    turn(1, [bash("ls"), text("one")]),
    turn(2, [bash("ls"), text("two")], { streaming: true }),
  ];
  expect(segments(items, true)).toMatchObject([
    { active: false },
    { streaming: false },
    { active: false },
    { streaming: true },
  ]);
  expect(segments([turn(1, [bash("ls")])], true)[0]).toMatchObject({
    active: true,
  });
});

it("counts distinct files, commands and other calls", () => {
  const { label, changedFiles, running } = summary([
    thinking("plan"),
    file("read", "a"),
    file("read", "a"),
    file("read", "b"),
    file("write", "z"),
    file("edit", "c"),
    file("edit", "z"),
    bash("ls"),
    call({ name: "grep" }),
    call({ name: "grep" }),
  ]);
  expect(label).toBe(
    "Read 2 files, changed 2 files, ran 1 command, 2 other calls",
  );
  expect(changedFiles).toEqual(["z", "c"]);
  expect(running).toBe(false);
});

it("uses singulars and capitalizes the first word", () => {
  expect(summary([file("edit", "a"), bash("ls")]).label).toBe(
    "Changed 1 file, ran 1 command",
  );
  expect(summary([file("read", "a"), call({ name: "grep" })]).label).toBe(
    "Read 1 file, 1 other call",
  );
});

it("reports failed calls apart from the files", () => {
  const isError = { isError: true };
  expect(
    summary([
      file("read", "a", isError),
      file("edit", "b", isError),
      bash("x"),
    ]),
  ).toMatchObject({ label: "Ran 1 command", failed: 2, changedFiles: [] });
  expect(
    summary([file("read", "a", isError), file("read", "b", isError)]),
  ).toMatchObject({ label: "2 calls", failed: 2 });
});

it("names a single step", () => {
  expect(summary([file("read", "src/a.ts")]).label).toBe("read src/a.ts");
  expect(summary([bash("ls  -la")]).label).toBe("bash ls -la");
  expect(summary([call({ name: "read", args: null })]).label).toBe("read");
  expect(summary([thinking("a"), thinking("b")]).label).toBe("Thought");
});

it("names the current step while Pi works", () => {
  const done = file("read", "a");
  expect(
    summary([done, bash("one", { running: true }), bash("two", null)], true),
  ).toMatchObject({ label: "bash one", running: true, failed: 0 });
  expect(summary([done, bash("ls", null)], true).label).toBe("bash ls");
  expect(summary([done, thinking("next")], true).label).toBe("Thinking");
  expect(summary([thinking("plan")], true).label).toBe("Thinking");
  expect(summary([done, bash("ls")], true)).toMatchObject({
    label: "Read 1 file, ran 1 command",
    running: true,
  });
});
