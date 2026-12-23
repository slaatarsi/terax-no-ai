import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { parseSequence } from "./lib/sequence";
import { PiSequenceControls } from "./PiSequenceActions";
import { PiSequenceCard, PiStepJumpContext } from "./PiSequenceCard";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));

const at = (minute: number) => new Date(minute * 60_000).toISOString();

function render(changes: object, prompted: string[] = []) {
  const run = parseSequence([
    JSON.stringify({
      id: "r1",
      kind: "specs",
      template: "implement",
      status: "failed",
      ...changes,
    }),
  ]);
  if (!run) throw new Error("malformed run");
  return renderToString(
    <PiStepJumpContext
      value={(_, id) => (prompted.includes(id) ? () => {} : null)}
    >
      <PiSequenceCard run={run} />
    </PiStepJumpContext>,
  ).replace(/<!-- -->/g, "");
}

const count = (html: string, text: string) => html.split(text).length - 1;

const demo = {
  startedAt: at(0),
  endedAt: at(12),
  error: "05-sequence-demo-retry: Agent reported failure",
  steps: [
    ...["01-long-answer", "02-work-summary", "03-failed-call", "04-live"].map(
      (id) => ({
        id,
        path: `specs/${id}.md`,
        status: "completed",
        attempts: 1,
        startedAt: at(1),
        endedAt: at(4),
        summary: `Secret summary of ${id}`,
      }),
    ),
    {
      id: "05-sequence-demo-retry",
      path: "specs/05-sequence-demo-retry.md",
      status: "failed",
      attempts: 2,
      startedAt: at(11),
      endedAt: at(12),
      reason: "Agent reported failure",
      summary: "Intentional demo failure. Run /sequence-retry.",
    },
  ],
};

it("explains a failure without a click, and keeps the rest closed", () => {
  const html = render(demo, ["01-long-answer", "05-sequence-demo-retry"]);
  expect(html).toContain("Sequence /implement</p>");
  expect(html).toContain('aria-label="4 of 5 done, 1 failed"');
  expect(html).toContain(">12 min</span>");
  expect(count(html, ">3 min</span>")).toBe(4);
  expect(html).toContain("Attempt 2");
  expect(count(html, ">Failed<")).toBe(1);
  expect(count(html, "Agent reported failure")).toBe(1);
  expect(html).toContain("Intentional demo failure. Run /sequence-retry.");
  expect(html).not.toContain("Secret summary");
  expect(count(html, 'aria-expanded="false"')).toBe(4);
  expect(count(html, 'aria-expanded="true"')).toBe(1);
  expect(count(html, "Show output")).toBe(1);
  expect(count(html, "Open spec")).toBe(1);
  expect(html).not.toContain("Open log");
});

it("has actions below the list of the newest run only", () => {
  const parse = (id: string) =>
    parseSequence([
      JSON.stringify({
        id,
        kind: "specs",
        template: "implement",
        ...demo,
        status: "failed",
      }),
    ]);
  const [old, newest] = [parse("r1"), parse("r2")];
  if (!old || !newest) throw new Error("malformed run");
  const html = (run: typeof old) =>
    renderToString(
      <PiSequenceControls run={newest} onSend={vi.fn()}>
        <PiSequenceCard run={run} />
      </PiSequenceControls>,
    );
  expect(html(newest)).toMatch(/<\/ol>.*>Retry<\/button>/);
  expect(html(old)).not.toContain("Retry<");
});

it("shows a run error that no failed step explains", () => {
  expect(render({ ...demo, error: "Runner error: disk full" })).toContain(
    "Runner error: disk full",
  );
});

it("escapes the output of a failed check", () => {
  const check = { command: "pnpm test", output: "<img src=x>\n1 failed" };
  const html = render({
    steps: [{ id: "01", status: "failed", check }],
  });
  expect(html).toContain("<code>pnpm test</code>");
  expect(html).toContain("&lt;img src=x&gt;\n1 failed</pre>");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("Show output");
});

it("shows running and waiting steps without a toggle", () => {
  const html = render({
    status: "running",
    steps: [
      { id: "01", status: "running", reason: "Running validation commands" },
      { id: "02", status: "pending" },
    ],
  });
  expect(html).toContain("Running validation commands");
  expect(html).toContain(">Waiting<");
  expect(count(html, "animate-spin")).toBe(1);
  expect(html).not.toContain("<button");
});

it("shows lanes with their progress, pull request and log", () => {
  const html = render({
    kind: "lanes",
    steps: [
      { id: "feat/a", status: "published", prUrl: "https://example.com/1" },
      {
        id: "feat/b",
        status: "running",
        progress: { done: 1, total: 3, current: "02-b" },
      },
      { id: "feat/c", status: "publish_failed", reason: "No", log: "/c.log" },
    ],
  });
  expect(count(html, "Pull request")).toBe(1);
  expect(html).toContain(">02-b</span>");
  expect(html).toContain("2 of 3</span>");
  expect(count(html, "Open log")).toBe(1);
});

it("hides the older finished steps of a long run", () => {
  const steps = Array.from({ length: 20 }, (_, i) => ({
    id: `step-${i + 1}.`,
    status:
      i === 2
        ? "failed"
        : i < 17
          ? "completed"
          : i < 18
            ? "running"
            : "pending",
  }));
  const html = render({ status: "running", steps });
  expect(html).toContain("Show 14 finished specs");
  expect(count(html, "<li>")).toBe(6);
  for (const n of [3, 16, 17, 18, 19, 20]) {
    expect(html).toContain(`>step-${n}.<`);
  }
  expect(html).not.toContain(">step-15.<");
  expect(render({ steps: steps.slice(0, 10) })).not.toContain("finished");
});
