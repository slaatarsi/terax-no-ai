/** The widget in which `src-tauri/pi-host/terax-host.ts` reports Pi Sequence. */
export const SEQUENCE_KEY = "terax:sequence";

const RUN_STATUSES = [
  "running",
  "paused",
  "stopped",
  "completed",
  "failed",
  "interrupted",
] as const;

export type PiSequenceStepState =
  | "waiting"
  | "running"
  | "done"
  | "failed"
  | "stopped"
  | "skipped";

const STEP_STATES = new Map<string, PiSequenceStepState>([
  ["pending", "waiting"],
  ["running", "running"],
  ["setup", "running"],
  ["publishing", "running"],
  ["completed", "done"],
  ["published", "done"],
  ["empty", "done"],
  ["failed", "failed"],
  ["publish_failed", "failed"],
  ["cancelled", "stopped"],
  ["interrupted", "stopped"],
  ["paused", "stopped"],
  ["stopped", "stopped"],
  ["skipped", "skipped"],
]);

/** One spec, or one lane of a parallel run. */
export type PiSequenceStep = {
  /** The branch for a lane. */
  id: string;
  path: string | null;
  state: PiSequenceStepState;
  /** 0 before the first start, and always for a lane. */
  attempts: number;
  /** Epoch milliseconds, like every time here. */
  startedAt: number | null;
  endedAt: number | null;
  reason: string | null;
  summary: string | null;
  /** The first validation command that failed. */
  check: { command: string; output: string } | null;
  /** How far a lane is with its own specs. */
  progress: { done: number; total: number; current: string | null } | null;
  prUrl: string | null;
  log: string | null;
};

export type PiSequenceRun = {
  id: string;
  kind: "specs" | "lanes";
  /** Without the slash. */
  template: string;
  status: (typeof RUN_STATUSES)[number];
  /** Asked to pause after the current spec, or to stop the lanes. */
  pausing: boolean;
  stopOnFailure: boolean;
  startedAt: number | null;
  endedAt: number | null;
  error: string | null;
  steps: PiSequenceStep[];
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

const count = (value: unknown) => (typeof value === "number" ? value : 0);

function time(value: unknown): number | null {
  const ms = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(ms) ? null : ms;
}

function parseStep(value: unknown): PiSequenceStep[] {
  const step = record(value);
  if (typeof step?.id !== "string" || typeof step.status !== "string") {
    return [];
  }
  const check = record(step.check);
  const progress = record(step.progress);
  return [
    {
      id: step.id,
      path: text(step.path),
      state: STEP_STATES.get(step.status) ?? "waiting",
      attempts: count(step.attempts),
      startedAt: time(step.startedAt),
      endedAt: time(step.endedAt),
      reason: text(step.reason),
      summary: text(step.summary),
      check:
        typeof check?.command === "string"
          ? { command: check.command, output: text(check.output) ?? "" }
          : null,
      progress:
        typeof progress?.total === "number"
          ? {
              done: count(progress.done),
              total: progress.total,
              current: text(progress.current),
            }
          : null,
      prUrl: text(step.prUrl),
      log: text(step.log),
    },
  ];
}

export function parseSequence(
  lines: string[] | undefined,
): PiSequenceRun | null {
  let value: unknown;
  try {
    value = JSON.parse(lines?.[0] ?? "");
  } catch {
    return null;
  }
  const run = record(value);
  if (!run) return null;
  const { id, kind, template, steps } = run;
  const status = RUN_STATUSES.find((known) => known === run.status);
  if (
    typeof id !== "string" ||
    (kind !== "specs" && kind !== "lanes") ||
    typeof template !== "string" ||
    !status ||
    !Array.isArray(steps)
  ) {
    return null;
  }
  return {
    id,
    kind,
    template,
    status,
    pausing: run.pausing === true,
    stopOnFailure: run.stopOnFailure === true,
    startedAt: time(run.startedAt),
    endedAt: time(run.endedAt),
    error: text(run.error),
    steps: steps.flatMap(parseStep),
  };
}

/** Without seconds, so that a running time does not flicker. */
export function formatElapsed(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** The prompt of the latest attempt at a spec. */
export function stepPrompt<
  T extends { step?: { run: string; id: string; attempt: number } },
>(prompts: T[], run: string, id: string): T | null {
  let latest: T | null = null;
  for (const prompt of prompts) {
    const { step } = prompt;
    if (step?.run !== run || step.id !== id) continue;
    if (step.attempt >= (latest?.step?.attempt ?? 0)) latest = prompt;
  }
  return latest;
}

/** Null while the conversation has none. */
export function newestRun(
  items: ({ kind: "sequence"; run: PiSequenceRun } | { kind: string })[],
): PiSequenceRun | null {
  // Backwards: it runs on every update, and a run is near the end.
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index];
    if ("run" in item) return item.run;
  }
  return null;
}

/** The run in one plain sentence. */
export function sequenceSummary({
  kind,
  status,
  pausing,
  steps,
}: PiSequenceRun): string {
  const total = steps.length;
  const number = (state: PiSequenceStepState) =>
    steps.filter((step) => step.state === state).length;
  const done = number("done");
  const failed = number("failed");
  const skipped = number("skipped");
  const sentence = (first: string, ...others: [number, string][]) =>
    [
      first,
      ...others.filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}`),
    ].join(", ");

  if (kind === "lanes") {
    const lanes = `${done} of ${total} ${total === 1 ? "lane" : "lanes"} done`;
    return sentence(
      status === "running" && pausing ? `Stopping, ${lanes}` : lanes,
      [number("running"), "running"],
      [failed, "failed"],
      [number("stopped"), "stopped"],
    );
  }
  let first = `${done} of ${total} done`;
  const current = steps.findIndex(({ state }) => state === "running") + 1;
  const ended = done + failed + skipped;
  if (status === "running") {
    if (pausing) first = `Pausing after this spec, ${first}`;
    else if (current > 0) first = `Running ${current} of ${total}`;
  } else if (status === "paused") {
    first = `Paused, ${first}`;
  } else if (ended < total) {
    first = `Stopped after ${ended} of ${total}`;
  }
  return sentence(first, [failed, "failed"], [skipped, "skipped"]);
}

const isResolved = ({ state }: PiSequenceStep) =>
  state === "done" || state === "skipped";

/** From the steps: the status can be out of date after the last one. */
export function isUnfinished({ status, steps }: PiSequenceRun): boolean {
  return status === "running" || !steps.every(isResolved);
}

/** The commands that make sense now, the main one first. */
export function sequenceActions(
  run: PiSequenceRun,
): { label: string; command: string }[] {
  const { kind, status, pausing, stopOnFailure, steps } = run;
  if (!isUnfinished(run)) return [];
  if (kind === "lanes") {
    if (status !== "running") {
      return [{ label: "Resume lanes", command: "/sequence-lanes resume" }];
    }
    return pausing
      ? []
      : [{ label: "Stop lanes", command: "/sequence-lanes stop" }];
  }
  if (status === "running") {
    const stop = { label: "Stop", command: "/sequence-stop" };
    return pausing
      ? [stop]
      : [{ label: "Pause after this spec", command: "/sequence-pause" }, stop];
  }
  const failed = steps.findIndex(({ state }) => state === "failed");
  if (failed < 0) return [{ label: "Resume", command: "/sequence-resume" }];
  const retry = { label: "Retry", command: "/sequence-retry" };
  const canSkip =
    stopOnFailure &&
    steps
      .slice(failed + 1)
      .some(({ state }) => state === "waiting" || state === "stopped");
  return canSkip
    ? [
        retry,
        { label: "Skip and continue", command: "/sequence-resume --skip" },
      ]
    : [retry];
}
