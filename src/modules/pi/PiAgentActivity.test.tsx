import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PiAgentActivity as Activity } from "./lib/agentActivity";
import { PiAgentActivity } from "./PiAgentActivity";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));
vi.mock("@/modules/workspace", () => ({ currentWorkspaceEnv: vi.fn() }));
vi.mock("@/modules/markdown/markdown-code", () => ({ MarkdownCode: "code" }));

const render = (activity: Activity | null) =>
  renderToString(<PiAgentActivity activity={activity} />);

it("keeps an empty status region while there is nothing to say", () => {
  const html = render(null);
  expect(html).toMatch(/<span role="status"[^>]*><\/span>/);
  expect(html).not.toContain("<svg");
});

it("announces the kind of work, not the command", () => {
  const html = render({
    question: false,
    text: "Run pnpm test",
    detail: "Running, +2 more",
    announcement: "Running a command",
  });
  expect(html.match(/role="status"/g)).toHaveLength(1);
  expect(html).toMatch(/role="status"[^>]*>Running a command</);
  expect(html).toContain("animate-spin");
  expect(html.indexOf("aria-hidden")).toBeLessThan(
    html.indexOf(">Run pnpm test<"),
  );
  expect(html).toContain(">Running, +2 more<");
});

it("marks a question without a spinner", () => {
  const html = render({
    question: true,
    text: "Waiting for your answer",
    detail: null,
    announcement: "Waiting for your answer",
  });
  expect(html).toContain("text-warning");
  expect(html).not.toContain("animate-spin");
});
