import type { PiConversation, PiToolRun } from "./conversation";

/**
 * The widget in which the user's `pi-subagents` extension reports its
 * background runs to a host: one line, a prefix and then JSON.
 */
export const SUBAGENTS_KEY = "subagent-async";
const PREFIX = "PI_SUBAGENT_ASYNC_JSON:";
const VERSION = 1;

/** The tools that report on children running inside the call. */
const TOOLS = new Set(["subagent", "subagent_workflow"]);

export type PiSubagentState =
  | "waiting"
  | "running"
  | "done"
  | "failed"
  | "stopped";

const STATES = new Map<unknown, PiSubagentState>([
  ["queued", "waiting"],
  ["pending", "waiting"],
  ["running", "running"],
  ["complete", "done"],
  ["completed", "done"],
  ["failed", "failed"],
  ["rejected", "failed"],
  ["partial", "stopped"],
  ["paused", "stopped"],
  ["stopped", "stopped"],
]);

export type PiSubagent = {
  id: string;
  name: string;
  state: PiSubagentState;
  /** 1 and more for a child of the subagent above it. */
  depth: number;
  /** What it does now. */
  activity: string | null;
  needsAttention: boolean;
  /** Without the provider. */
  model: string | null;
  tools: number | null;
  /** Epoch milliseconds. */
  startedAt: number | null;
  /** Set once it ended, and where no start is known. */
  durationMs: number | null;
};

export type PiSubagentReport = {
  agents: PiSubagent[];
  /** Left out by the extension to keep the report small. */
  omitted: number;
  /** Every run in the report, also those without a row of their own. */
  runIds: string[];
};

type Fields = Record<string, unknown>;

const record = (value: unknown): Fields =>
  typeof value === "object" && value !== null ? (value as Fields) : {};
const records = (value: unknown): Fields[] =>
  Array.isArray(value) ? value.map(record) : [];
const text = (value: unknown): string | null =>
  (typeof value === "string" && value.trim()) || null;
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const isLive = ({ state }: PiSubagent) =>
  state === "running" || state === "waiting";

function modelName(value: unknown): string | null {
  return text(value)?.split("/").pop() || null;
}

function activityText(
  progress: unknown,
  tool: unknown,
  toolArgs?: unknown,
): string | null {
  const name = text(tool);
  return (
    text(progress) ??
    (name && `Using ${[name, text(toolArgs)].filter(Boolean).join(" ")}`)
  );
}

function toAgent(node: Fields, id: string, depth: number): PiSubagent {
  const activity = record(node.activity);
  const state = STATES.get(node.state) ?? "stopped";
  const startedAt = number(node.startedAt);
  const endedAt = number(node.endedAt);
  return {
    id,
    name: text(node.label) ?? text(node.agent) ?? "subagent",
    state,
    depth,
    activity: activityText(node.progressText, activity.currentTool),
    needsAttention: state === "running" && activity.state === "needs_attention",
    model: modelName(node.model),
    tools: number(activity.toolCount),
    startedAt,
    durationMs:
      startedAt !== null && endedAt !== null ? endedAt - startedAt : null,
  };
}

/** A run is only a frame around its steps; the steps are the subagents. */
function collect(
  node: Fields,
  parentId: string,
  depth: number,
  runIds: string[],
): PiSubagent[] {
  const id = `${parentId}/${node.id}`;
  for (const runId of [node.id, node.runId]) {
    if (typeof runId === "string") runIds.push(runId);
  }
  const children = records(node.children).filter(
    ({ kind }) => kind !== "host-step",
  );
  if (node.kind === "step") {
    return [
      toAgent(node, id, depth),
      ...children.flatMap((child) => collect(child, id, depth + 1, runIds)),
    ];
  }
  const steps = children.flatMap((child) => collect(child, id, depth, runIds));
  const self = toAgent(node, id, depth);
  // Between two steps a workflow still works, though none of them does.
  const between =
    node.kind === "workflow" && isLive(self) && !steps.some(isLive);
  return steps.length === 0 || between ? [self, ...steps] : steps;
}

/** Null without background runs, and for a report of an unknown shape. */
export function parseSubagents(
  lines: string[] | undefined,
): PiSubagentReport | null {
  const line = lines?.[0];
  if (!line?.startsWith(PREFIX)) return null;
  let snapshot: Fields;
  try {
    snapshot = record(JSON.parse(line.slice(PREFIX.length)));
  } catch {
    return null;
  }
  if (snapshot.version !== VERSION) return null;
  const omitted = record(snapshot.omitted);
  const runIds: string[] = [];
  // The extension puts the run that changed last first, so rows would jump.
  const runs = records(snapshot.runs).sort(
    (a, b) => (number(a.startedAt) ?? 0) - (number(b.startedAt) ?? 0),
  );
  return {
    agents: runs.flatMap((run) => collect(run, "", 0, runIds)),
    omitted: (number(omitted.runs) ?? 0) + (number(omitted.children) ?? 0),
    runIds,
  };
}

/** The children of a call that waits for them. */
function foreground(run: PiToolRun, background: string[]): PiSubagent[] {
  if (!run.running || !TOOLS.has(run.name)) return [];
  const details = record(run.partialResult?.details);
  const row = (
    key: unknown,
    child: Fields,
    state: unknown,
    name: string | null,
    live: Fields,
  ): PiSubagent => ({
    id: `${run.id}/${key}`,
    name: name ?? "subagent",
    state: STATES.get(state) ?? "stopped",
    depth: 0,
    activity: activityText(
      live.progressText,
      live.currentTool,
      live.currentToolArgs,
    ),
    needsAttention:
      state === "running" && live.activityState === "needs_attention",
    model: modelName(child.model),
    tools: number(live.toolCount),
    startedAt: null,
    durationMs: number(live.durationMs),
  });
  return [
    ...records(details.progress).map((child, index) =>
      row(child.index ?? index, child, child.status, text(child.agent), child),
    ),
    ...records(record(details.workflowChildren).children)
      .filter(({ runId }) => !background.includes(runId as string))
      .map((child) =>
        row(
          child.childId,
          child,
          child.state,
          text(child.sessionName) ?? text(child.agent) ?? text(child.childId),
          record(child.activity),
        ),
      ),
  ];
}

/** All subagents of the session, those in the background first. */
export function subagentReport({
  subagents,
  tools,
}: Pick<PiConversation, "subagents" | "tools">): {
  agents: PiSubagent[];
  omitted: number;
} {
  const runIds = subagents?.runIds ?? [];
  return {
    agents: [
      ...(subagents?.agents ?? []),
      ...Object.values(tools).flatMap((run) => foreground(run, runIds)),
    ],
    omitted: subagents?.omitted ?? 0,
  };
}

export function hasLiveSubagents(report: PiSubagentReport | null): boolean {
  return report?.agents.some(isLive) ?? false;
}

/** Such as "2 subagents working · 1 done"; "" without any. */
export function subagentSummary(agents: PiSubagent[]): string {
  const count = (state: PiSubagentState) =>
    agents.filter((agent) => agent.state === state).length;
  const parts = [
    [count("running"), "working"],
    [count("waiting"), "waiting"],
    [count("done"), "done"],
    [count("failed"), "failed"],
    [count("stopped"), "stopped"],
  ] as const;
  return parts
    .filter(([n]) => n > 0)
    .map(([n, word], index) =>
      index === 0
        ? `${n} ${n === 1 ? "subagent" : "subagents"} ${word}`
        : `${n} ${word}`,
    )
    .join(" · ");
}
