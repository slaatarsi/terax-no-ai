import { describe, expect, it } from "vitest";
import {
  formatElapsed,
  parseSequence,
  type PiSequenceRun,
  type PiSequenceStep,
  sequenceActions,
  sequenceSummary,
  stepPrompt,
} from "./sequence";

const report = {
  id: "r1",
  kind: "specs",
  template: "implement",
  status: "failed",
  pausing: false,
  stopOnFailure: true,
  startedAt: "1970-01-01T00:00:01.000Z",
  endedAt: "1970-01-01T00:00:09.000Z",
  error: "01-a: broken",
  steps: [] as unknown[],
};
const parse = (changes: object) =>
  parseSequence([JSON.stringify({ ...report, ...changes })]);
const stepOf = (step: object): PiSequenceStep | undefined =>
  parse({ steps: [step] })?.steps[0];

describe("parseSequence", () => {
  it("reads a run of specs", () => {
    const step = {
      id: "01-a",
      path: "specs/01-a.md",
      status: "failed",
      attempts: 2,
      startedAt: "1970-01-01T00:00:01.000Z",
      endedAt: "1970-01-01T00:00:02.000Z",
      reason: "broken",
      summary: "It broke",
      check: { command: "pnpm test", output: "1 failed" },
    };
    const { status: _, ...rest } = step;
    expect(parse({ steps: [step] })).toEqual({
      ...report,
      startedAt: 1000,
      endedAt: 9000,
      steps: [
        {
          ...rest,
          state: "failed",
          startedAt: 1000,
          endedAt: 2000,
          progress: null,
          prUrl: null,
          log: null,
        },
      ],
    });
  });

  it("reads the progress of a lane", () => {
    const progress = { done: 1, total: 3, current: "02-b" };
    expect(
      stepOf({ id: "feat/a", status: "publishing", progress }),
    ).toMatchObject({ state: "running", attempts: 0, path: null, progress });
  });

  it("tolerates missing and wrong optional fields", () => {
    expect(
      parse({ startedAt: "soon", endedAt: undefined, error: 4 }),
    ).toMatchObject({ startedAt: null, endedAt: null, error: null });
    expect(
      stepOf({ id: "a", status: "running", check: {}, progress: 3, log: [] }),
    ).toMatchObject({ check: null, progress: null, log: null });
  });

  it("skips malformed steps, and takes an unknown status as waiting", () => {
    const steps = [
      null,
      "a",
      { id: 1, status: "failed" },
      { id: "a" },
      { id: "b", status: "constructor" },
    ];
    expect(parse({ steps })?.steps).toMatchObject([
      { id: "b", state: "waiting" },
    ]);
  });

  it("rejects anything else", () => {
    for (const lines of [undefined, [], [""], ["null"], ["[]"], ["{}"]]) {
      expect(parseSequence(lines)).toBeNull();
    }
    for (const change of [
      { id: 1 },
      { kind: "other" },
      { template: null },
      { status: "exploded" },
      { steps: {} },
    ]) {
      expect(parse(change)).toBeNull();
    }
  });
});

it.each([
  [-5, "under 1 min"],
  [59_999, "under 1 min"],
  [60_000, "1 min"],
  [3_599_999, "59 min"],
  [3_900_000, "1 h 05 min"],
  [90_000_000, "25 h 00 min"],
])("formatElapsed(%i)", (ms, expected) => {
  expect(formatElapsed(ms)).toBe(expected);
});

it("finds the prompt of the latest attempt at a spec", () => {
  const prompt = (run: string, id: string, attempt: number) => ({
    step: { run, id, attempt },
  });
  const prompts = [
    {},
    prompt("r1", "01", 2),
    prompt("r1", "01", 1),
    prompt("r1", "02", 3),
    prompt("r2", "01", 4),
  ];
  expect(stepPrompt(prompts, "r1", "01")).toBe(prompts[1]);
  expect(stepPrompt(prompts, "r2", "01")).toBe(prompts[4]);
  expect(stepPrompt(prompts, "r2", "02")).toBeNull();
  expect(stepPrompt([], "r1", "01")).toBeNull();
});

describe("sequenceSummary", () => {
  const summary = (
    status: PiSequenceRun["status"],
    steps: string,
    kind = "specs",
    pausing = false,
  ) => {
    const run = parse({
      status,
      kind,
      pausing,
      steps: steps.split(" ").map((step, i) => ({ id: `${i}`, status: step })),
    });
    return run && sequenceSummary(run);
  };

  it.each([
    [
      "running",
      "completed failed running pending pending",
      "Running 3 of 5, 1 failed",
    ],
    ["running", "completed pending", "1 of 2 done"],
    ["paused", "completed completed pending", "Paused, 2 of 3 done"],
    ["completed", "completed", "1 of 1 done"],
    ["completed", "completed skipped", "1 of 2 done, 1 skipped"],
    ["failed", "completed failed", "1 of 2 done, 1 failed"],
    ["failed", "completed failed pending", "Stopped after 2 of 3, 1 failed"],
    ["stopped", "completed cancelled", "Stopped after 1 of 2"],
    ["interrupted", "interrupted pending", "Stopped after 0 of 2"],
  ] as const)("%s: %s", (status, steps, expected) => {
    expect(summary(status, steps)).toBe(expected);
  });

  it.each([
    [
      "running",
      "published empty running setup",
      "2 of 4 lanes done, 2 running",
    ],
    ["running", "running", "0 of 1 lane done, 1 running"],
    [
      "failed",
      "published publish_failed stopped",
      "1 of 3 lanes done, 1 failed, 1 stopped",
    ],
  ] as const)("lanes %s: %s", (status, steps, expected) => {
    expect(summary(status, steps, "lanes")).toBe(expected);
  });

  it("says that a running run will pause or stop", () => {
    const steps = "completed running pending";
    expect(summary("running", steps, "specs", true)).toBe(
      "Pausing after this spec, 1 of 3 done",
    );
    expect(summary("running", steps, "lanes", true)).toBe(
      "Stopping, 1 of 3 lanes done, 1 running",
    );
    expect(summary("paused", "completed pending", "specs", true)).toBe(
      "Paused, 1 of 2 done",
    );
  });
});

describe("sequenceActions", () => {
  const PAUSE = "Pause after this spec: /sequence-pause";
  const STOP = "Stop: /sequence-stop";
  const RETRY = "Retry: /sequence-retry";
  const SKIP = "Skip and continue: /sequence-resume --skip";
  const RESUME = "Resume: /sequence-resume";
  const STOP_LANES = "Stop lanes: /sequence-lanes stop";
  const RESUME_LANES = "Resume lanes: /sequence-lanes resume";

  it.each([
    ["running", "completed running pending", {}, [PAUSE, STOP]],
    ["running", "failed running", { stopOnFailure: false }, [PAUSE, STOP]],
    ["running", "running pending", { pausing: true }, [STOP]],
    ["failed", "completed failed pending", {}, [RETRY, SKIP]],
    ["failed", "failed cancelled", {}, [RETRY, SKIP]],
    ["failed", "completed failed", {}, [RETRY]],
    ["failed", "pending failed completed", {}, [RETRY]],
    ["failed", "failed pending", { stopOnFailure: false }, [RETRY]],
    ["paused", "completed pending", { pausing: true }, [RESUME]],
    ["stopped", "completed cancelled", {}, [RESUME]],
    ["interrupted", "interrupted pending", {}, [RESUME]],
    ["completed", "completed skipped", {}, []],
    ["paused", "completed completed", {}, []],
    ["failed", "completed skipped", {}, []],
    ["running", "running pending", { kind: "lanes" }, [STOP_LANES]],
    ["running", "running", { kind: "lanes", pausing: true }, []],
    ["failed", "published publish_failed", { kind: "lanes" }, [RESUME_LANES]],
    ["stopped", "published stopped", { kind: "lanes" }, [RESUME_LANES]],
    ["stopped", "published pending", { kind: "lanes" }, [RESUME_LANES]],
    ["completed", "published empty", { kind: "lanes" }, []],
  ])("%s: %s %o", (status, steps, changes, expected) => {
    const run = parse({
      ...changes,
      status,
      steps: steps.split(" ").map((step, i) => ({ id: `${i}`, status: step })),
    });
    const actions = run ? sequenceActions(run) : [];
    expect(actions.map(({ label, command }) => `${label}: ${command}`)).toEqual(
      expected,
    );
  });
});
