import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import {
  initialConversation,
  type PiConversation,
  reduceConversation,
} from "./lib/conversation";
import {
  parseSubagents,
  SUBAGENTS_KEY,
  subagentReport,
  subagentSummary,
} from "./lib/subagents";
import { tabStatus } from "./lib/tabStatus";
import { PiSubagents } from "./PiSubagents";

const line = (snapshot: unknown) =>
  `PI_SUBAGENT_ASYNC_JSON:${JSON.stringify(snapshot)}`;

/** Written by the encoder of pi-subagents 0.91.0. */
const SNAPSHOT = {
  kind: "pi-subagents.async-status-snapshot",
  version: 1,
  generatedAt: 1000000,
  caps: {
    maxRuns: 20,
    maxChildrenPerNode: 8,
    maxDepth: 3,
    maxStringLength: 160,
    maxSerializedBytes: 32768,
  },
  omitted: { runs: 0, children: 0, byteLimitExceeded: false },
  runs: [
    {
      id: "r2",
      kind: "subagent",
      label: "worker",
      state: "running",
      startedAt: 1005000,
      updatedAt: 1090000,
      children: [
        {
          id: "step:0",
          kind: "step",
          label: "worker",
          state: "running",
          startedAt: 1005000,
          updatedAt: 1005000,
          activity: { currentTool: "bash", turnCount: 2, toolCount: 4 },
          agent: "worker",
          model: "openai-codex/gpt-6.2-sol",
          thinking: "medium",
        },
      ],
    },
    {
      id: "w1",
      kind: "workflow",
      label: "scout, reviewer",
      state: "running",
      startedAt: 1000000,
      updatedAt: 1080000,
      children: [
        {
          id: "map",
          kind: "step",
          label: "Map the code",
          state: "complete",
          startedAt: 1000000,
          updatedAt: 1030000,
          endedAt: 1030000,
          activity: { toolCount: 9 },
          agent: "scout",
        },
        {
          id: "rev",
          kind: "step",
          label: "reviewer",
          state: "queued",
          agent: "reviewer",
        },
      ],
    },
    {
      id: "f1",
      kind: "subagent",
      label: "scout",
      state: "failed",
      startedAt: 1001000,
      updatedAt: 1003000,
      endedAt: 1003000,
      children: [
        {
          id: "step:0",
          kind: "step",
          label: "scout",
          state: "failed",
          startedAt: 1001000,
          updatedAt: 1003000,
          endedAt: 1003000,
          agent: "scout",
        },
      ],
    },
  ],
};

const widget = (state: PiConversation, widgetLines?: string[]) =>
  reduceConversation(state, {
    type: "extension_ui_request",
    id: "1",
    method: "setWidget",
    widgetKey: SUBAGENTS_KEY,
    widgetLines,
  });
const idle: PiConversation = { ...initialConversation, status: "idle" };

const foreground = (name: string, details: unknown) =>
  reduceConversation(idle, {
    type: "tool_execution_update",
    toolCallId: "t1",
    toolName: name,
    args: {},
    partialResult: { details },
  });

it("lists the steps of each run, oldest run first", () => {
  const { agents, omitted } = subagentReport(widget(idle, [line(SNAPSHOT)]));
  expect(agents.map(({ name, state }) => [name, state])).toEqual([
    ["Map the code", "done"],
    ["reviewer", "waiting"],
    ["scout", "failed"],
    ["worker", "running"],
  ]);
  expect(agents[3]).toMatchObject({
    activity: "Using bash",
    model: "gpt-6.2-sol",
    tools: 4,
    startedAt: 1_005_000,
    durationMs: null,
  });
  expect(agents[0].durationMs).toBe(30_000);
  expect(omitted).toBe(0);
  expect(new Set(agents.map(({ id }) => id)).size).toBe(4);
  expect(subagentSummary(agents)).toBe(
    "1 subagent working · 1 waiting · 1 done · 1 failed",
  );
});

it("shows a workflow that works between two steps, and nested children", () => {
  const step = { kind: "step", state: "complete", label: "first" };
  const nested = { id: "n", kind: "subagent", state: "running", label: "deep" };
  const report = parseSubagents([
    line({
      version: 1,
      omitted: { runs: 1, children: 2 },
      runs: [
        {
          id: "w",
          kind: "workflow",
          state: "running",
          label: "flow",
          children: [{ ...step, id: "a" }],
        },
        {
          id: "r",
          kind: "subagent",
          state: "running",
          label: "x",
          children: [
            { ...step, id: "b", state: "running", children: [nested] },
          ],
        },
      ],
    }),
  ]);
  expect(report?.agents.map(({ name, depth }) => [name, depth])).toEqual([
    ["flow", 0],
    ["first", 0],
    ["first", 0],
    ["deep", 1],
  ]);
  expect(report?.omitted).toBe(3);
});

it("never shows the raw report, and drops it with the runs and with Pi", () => {
  for (const bad of ["x", "PI_SUBAGENT_ASYNC_JSON:{", line({ version: 2 })]) {
    expect(widget(idle, [bad])).toMatchObject({ subagents: null, widgets: {} });
  }
  const working = widget(idle, [line(SNAPSHOT)]);
  expect(working.widgets).toEqual({});
  expect(widget(working).subagents).toBeNull();
  const exited = reduceConversation(working, {
    type: "client_exit",
    code: 1,
    stderrTail: "",
  });
  expect(exited.subagents).toBeNull();
});

it("lists the children of a call that waits for them, once", () => {
  const progress = [
    {
      index: 0,
      agent: "scout",
      status: "running",
      currentTool: "read",
      currentToolArgs: "a.ts",
      toolCount: 2,
      durationMs: 4200,
    },
  ];
  expect(
    subagentReport(foreground("subagent", { progress })).agents,
  ).toMatchObject([
    { name: "scout", activity: "Using read a.ts", durationMs: 4200 },
  ]);
  expect(subagentReport(foreground("other", { progress })).agents).toEqual([]);

  const children = [
    { childId: "a", runId: "r2", agent: "worker", state: "running" },
    { childId: "b", agent: "reviewer", state: "pending" },
  ];
  const workflow = widget(
    foreground("subagent_workflow", { workflowChildren: { children } }),
    [line(SNAPSHOT)],
  );
  expect(subagentReport(workflow).agents.map(({ name }) => name)).toEqual([
    "Map the code",
    "reviewer",
    "scout",
    "worker",
    "reviewer",
  ]);
});

it("counts background subagents as work of the tab", () => {
  expect(tabStatus(idle)).toBeNull();
  expect(tabStatus(widget(idle, [line(SNAPSHOT)]))).toBe("working");
});

it("shows nothing without subagents", () => {
  const html = renderToString(<PiSubagents agents={[]} omitted={0} />);
  expect(html).not.toContain("<section");
  const { agents } = subagentReport(widget(idle, [line(SNAPSHOT)]));
  const list = renderToString(<PiSubagents agents={agents} omitted={2} />);
  expect(list).toContain('aria-expanded="true"');
  expect(list).toContain("Using bash");
  expect(list.replace(/<!-- -->/g, "")).toContain("+2 more");
});
