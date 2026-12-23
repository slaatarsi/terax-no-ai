import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { parseSequence } from "./lib/sequence";
import { PiSequenceControls } from "./PiSequenceActions";
import { PiSequenceBar } from "./PiSequenceBar";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));

function render(status: string, steps: string[], exited = false) {
  const run = parseSequence([
    JSON.stringify({
      id: "r1",
      kind: "specs",
      template: "implement",
      status,
      stopOnFailure: true,
      steps: steps.map((step, i) => ({ id: `0${i + 1}-spec`, status: step })),
    }),
  ]);
  if (!run) throw new Error("malformed run");
  const html = renderToString(
    <PiSequenceControls run={exited ? null : run} onSend={vi.fn()}>
      <PiSequenceBar run={run} onShow={vi.fn()} />
    </PiSequenceControls>,
  );
  const [, announced, bar] = /^<p[^>]*>(.*?)<\/p>(.*)$/.exec(html) ?? [];
  return { announced, bar };
}

it("shows a running run with its current spec", () => {
  const { announced, bar } = render("running", [
    "completed",
    "running",
    "pending",
  ]);
  expect(announced).toBe("");
  expect(bar).toContain("animate-spin");
  expect(bar).toContain(">Running 2 of 3<");
  expect(bar).toContain(">02-spec<");
  expect(bar).toMatch(/>Pause after this spec<.*>Stop</);
  expect(bar).not.toContain("Hide sequence status");
});

it("shows and announces a failure", () => {
  const { announced, bar } = render("failed", [
    "completed",
    "failed",
    "pending",
  ]);
  expect(announced).toBe(
    "02-spec failed. Sequence: Stopped after 2 of 3, 1 failed",
  );
  expect(bar).not.toContain("animate-spin");
  expect(bar).toContain(">02-spec<");
  expect(bar).toMatch(/>Retry<.*>Skip and continue</);
  expect(bar).toContain('aria-label="Hide sequence status"');
});

it.each([
  ["completed", ["completed", "skipped"]],
  // Paused during the last spec.
  ["paused", ["completed", "completed"]],
  ["stopped", ["completed", "cancelled"]],
])("shows nothing for a %s run, but announces its end", (status, steps) => {
  const { announced, bar } = render(status, steps);
  expect(announced).toContain("Sequence: ");
  expect(bar).toBe("");
});

it("has no actions once Pi has exited", () => {
  const { bar } = render("interrupted", ["interrupted", "pending"], true);
  expect(bar).toContain(">01-spec<");
  expect(bar).not.toContain("Resume");
  expect(bar).toContain("Hide sequence status");
});
