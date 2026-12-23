import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { parseSequence } from "./lib/sequence";
import { parseSequencePreview } from "./lib/sequencePreview";
import { PiSequenceControls } from "./PiSequenceActions";
import { PiSequencePreview } from "./PiSequencePreview";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));

const COMMAND = "/sequence /implement specs/ --parallel --dry-run";

const LANES = `Dry run \u2014 /implement --parallel would run:
4 lane(s) from main (3 at a time), one worktree + branch + PR each:
  1. docs/long-answer-2  [#12 #13]
       @specs/demo/01-long-answer.md
  2. chore/work-summary-2
       @specs/demo/02-work-summary.md
       @specs/demo/03-failed-call.md
  3. feat/live
       @specs/demo/04-live.md
  4. fix/retry
       @specs/demo/05-<img src=x>.md`;

const WARNINGS = `

Warnings:
  ! 29 uncommitted change(s) are NOT included: .pi/secret.json, docs/x.md`;

type Controls = Partial<Parameters<typeof PiSequenceControls>[0]>;

function render(output: string, controls: Controls = {}) {
  const preview = parseSequencePreview(COMMAND, output);
  if (!preview) throw new Error("malformed preview");
  return renderToString(
    <PiSequenceControls run={null} onSend={vi.fn()} {...controls}>
      <PiSequencePreview command={COMMAND} preview={preview} />
    </PiSequenceControls>,
  ).replace(/<!-- -->/g, "");
}

const runButton = (html: string) =>
  /<button[^>]*>Run [^<]*<\/button>/.exec(html)?.[0];

it("shows lanes with their specs, and the details of a warning closed", () => {
  const html = render(LANES + WARNINGS);
  expect(html).toContain("Sequence preview /implement</p>");
  expect(html).toContain("4 lanes, 5 specs, 3 at a time");
  expect(html).toContain("branch and pull request from main.");
  expect(html).toContain("docs/long-answer-2</p>");
  expect(html).toContain("#12 #13</p>");
  expect(html).toMatch(
    /title="@specs\/demo\/03-failed-call\.md"[^>]*>03-failed-call<\/button>/,
  );
  expect(html).toContain(
    "Warning: </span>29 uncommitted change(s) are NOT included</p>",
  );
  expect(html).toContain("Show details");
  expect(html).toContain('aria-expanded="false"');
  expect(html).not.toContain("secret.json");
  expect(runButton(html)).toContain(">Run 4 lanes<");
  expect(runButton(html)).not.toContain('disabled=""');
});

it("escapes HTML in a path", () => {
  const html = render(LANES);
  expect(html).toContain("05-&lt;img src=x&gt;</button>");
  expect(html).not.toContain("<img");
});

it("numbers the specs of a sequential run", () => {
  const html =
    render(`Dry run \u2014 /implement would run 1 specification(s), each in a fresh session:
   1. specs/01-a.md
MCP: All 9 server(s) are disabled`);
  expect(html).toContain("<p>1 spec</p>");
  expect(html).toContain("Each spec runs in a fresh session, in this order.");
  expect(html).toContain("MCP: All 9 server(s) are disabled");
  expect(runButton(html)).toContain(">Run 1 spec<");
});

it("shows errors without a button to run", () => {
  const html = render(`${LANES}\n\nErrors:\nNo origin remote: cannot push`);
  expect(html).toContain("This would not start");
  expect(html).toContain("No origin remote: cannot push");
  expect(runButton(html)).toBeUndefined();
});

it("cannot run while a sequence is running, or after Pi has exited", () => {
  const run = parseSequence([
    JSON.stringify({
      id: "r1",
      kind: "specs",
      template: "implement",
      status: "running",
      steps: [{ id: "01", status: "running" }],
    }),
  ]);
  if (!run) throw new Error("malformed run");
  expect(runButton(render(LANES, { run }))).toContain('disabled=""');
  expect(runButton(render(LANES, { exited: true }))).toContain('disabled=""');
});
