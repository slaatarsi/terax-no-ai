import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PiToolRun } from "./lib/conversation";
import { PiToolRow } from "./PiToolRow";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));

const output = (text: string) => ({
  content: [{ type: "text" as const, text }],
});

function render(
  name: string,
  args: unknown,
  patch: Partial<PiToolRun> | null,
  { pending = false, open = false } = {},
) {
  const run = patch && {
    id: "1",
    name,
    args,
    running: false,
    partialResult: null,
    result: null,
    isError: false,
    durationMs: null,
    ...patch,
  };
  return renderToString(
    <PiToolRow
      name={name}
      args={args}
      run={run ?? undefined}
      pending={pending}
      open={open}
    />,
  );
}

it.each([
  ["Pending", "text-pi-muted", null, true],
  ["Running", "text-primary", { running: true }, true],
  ["Done", "text-success", {}, false],
  ["Failed", "text-destructive", { isError: true }, false],
  ["No result", "text-pi-muted", null, false],
])("shows the state %s", (label, color, patch, pending) => {
  const html = render("bash", { command: "ls" }, patch, { pending });
  const icon = html.match(/<svg[^>]*role="img"[^>]*>/g);
  expect(icon).toHaveLength(1);
  expect(icon?.[0]).toContain(`aria-label="${label}"`);
  expect(icon?.[0]).toContain(color);
  const asText = label === "Failed" || label === "No result";
  expect(html.includes(`>${label}</span>`)).toBe(asText);
});

it("names the operation and shows a known duration", () => {
  const html = render("bash", { command: "ls" }, { durationMs: 1234 });
  expect(html).toContain('title="bash">Run</span>');
  expect(html).toContain('tabular-nums">1.2s</span>');
  expect(render("bash", { command: "ls" }, {})).not.toContain("tabular-nums");
});

it("labels the sections and offers a copy of each", () => {
  const run = { isError: true, result: output("boom") };
  const html = render("bash", { command: "ls" }, run);
  const order = [
    'aria-expanded="true"',
    'aria-label="Copy command"',
    'aria-label="Error"',
    'aria-label="Copy error"',
    "boom",
  ].map((text) => html.indexOf(text));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

it("reaches the row, then its file, then the copy buttons", () => {
  const html = render(
    "write",
    { path: "a.ts", content: "x" },
    { result: output("ok") },
    { open: true },
  );
  const names = [...html.matchAll(/<button.*?<\/button>/gs)].map(
    ([button]) => button.match(/title="([^"]*)"/)?.[1],
  );
  expect(names).toEqual(["write", "Open a.ts", "Copy content", "Copy output"]);
});

it("shows an unknown tool with nested arguments and a cut output", () => {
  const html = render(
    "web_search",
    { filter: { site: ["a.dev"] } },
    { result: output("line\n".repeat(900)) },
    { open: true },
  );
  expect(html).toContain('title="web_search">web_search</span>');
  expect(html).toContain("&quot;site&quot;: [\n");
  expect(html).toContain("Cut: showing the first");
  expect(html).toContain('aria-label="Copy output"');
});

it("says that a call has no result instead of no output", () => {
  const html = render("bash", { command: "ls" }, null, { open: true });
  expect(html).toContain("Pi reported no result");
  expect(html).not.toContain("No output");
});
