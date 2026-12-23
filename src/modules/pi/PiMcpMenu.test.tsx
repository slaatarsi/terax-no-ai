import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PiMcpServer } from "./lib/mcpServers";
import { PiMcpServers } from "./PiMcpMenu";

const server = (
  name: string,
  status: PiMcpServer["status"],
  patch: Partial<PiMcpServer> = {},
): PiMcpServer => ({ name, status, toolCount: 0, reason: null, ...patch });

const servers = [
  server("playwright", "connected", { toolCount: 23 }),
  server("figcraft", "disabled"),
  server("locked", "blocked", { reason: "Project not trusted" }),
];

function render(props: Partial<ComponentProps<typeof PiMcpServers>>) {
  return renderToString(
    <PiMcpServers
      servers={servers}
      changes={[]}
      loaded
      error={null}
      applying={false}
      blocker={null}
      onToggle={vi.fn()}
      onApply={vi.fn()}
      onUndo={vi.fn()}
      onRetry={vi.fn()}
      onOpenInTerminal={vi.fn()}
      {...props}
    />,
  ).replace(/<!-- -->/g, "");
}

const switches = (html: string) =>
  html.match(/<button[^>]*role="switch"[^>]*>/g) ?? [];

const button = (html: string, label: string) =>
  html.match(/<button[^>]*>(?:(?!<\/button>).)*/g)?.find((candidate) => {
    return candidate.replace(/<[^>]*>/g, "") === label;
  });

it("shows each server with its state and a labelled switch", () => {
  const html = render({ blocker: "No changes to apply." });
  for (const text of [
    ">Connected, 23 tools<",
    ">Off<",
    ">Project not trusted<",
    ">No changes to apply.<",
    'title="playwright"',
  ]) {
    expect(html).toContain(text);
  }
  const [on, off, blocked] = switches(html);
  expect(on).toContain('aria-label="playwright"');
  expect(on).toContain('aria-checked="true"');
  expect(on).not.toContain("disabled=");
  expect(off).toContain('aria-checked="false"');
  expect(blocked).toContain("disabled=");
  expect(button(html, "Apply")).toContain("disabled=");
  expect(button(html, "Undo")).toBeUndefined();
});

it("shows a staged change until it is applied", () => {
  const changes = [{ name: "figcraft", enabled: true }];
  const html = render({ changes });
  expect(html).toContain(">Off, on after apply<");
  expect(switches(html)[1]).toContain('aria-checked="true"');
  expect(html).toContain("Applying reloads Pi&#x27;s extensions.");
  expect(button(html, "Apply 1 change")).not.toContain("disabled=");
  expect(button(html, "Undo")).toBeDefined();

  const applying = render({ changes, applying: true });
  expect(button(applying, "Applying")).toContain("disabled=");
  expect(button(applying, "Undo")).toBeUndefined();
  for (const each of switches(applying)) expect(each).toContain("disabled=");
});

it.each([
  "Pi is working. Apply when it is done.",
  "A sequence is running. Apply when it is done.",
])("only stages changes while: %s", (blocker) => {
  const changes = [
    { name: "playwright", enabled: false },
    { name: "figcraft", enabled: true },
  ];
  const html = render({ changes, blocker });
  expect(html).toContain(`>${blocker}<`);
  expect(button(html, "Apply 2 changes")).toContain("disabled=");
  expect(switches(html)[0]).not.toContain("disabled=");
});

it("tells loading, a failure and no servers apart", () => {
  const loading = render({ servers: [], loaded: false });
  expect(loading).toContain("Loading servers");

  const failed = render({ servers: [], loaded: false, error: "no answer" });
  expect(failed).toContain("no answer");
  expect(button(failed, "Try again")).toBeDefined();
  expect(failed).not.toContain("Loading servers");

  const empty = render({ servers: [] });
  expect(empty).toContain("No MCP servers are set up");
  for (const html of [loading, failed, empty]) {
    expect(button(html, "Open in terminal")).toBeDefined();
    expect(button(html, "Apply")).toBeUndefined();
  }
});
