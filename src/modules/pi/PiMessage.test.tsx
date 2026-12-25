import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  modelNames,
  type PiAssistantItem,
  type PiBlock,
} from "./lib/conversation";
import type { PiPromptBlock } from "./lib/view";
import { PiModelNamesContext, PromptBlock } from "./PiMessage";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));
vi.mock("@/modules/markdown/markdown-code", () => ({ MarkdownCode: "code" }));

const answer = (
  id: number,
  model: string | undefined,
  ...blocks: PiBlock[]
): PiAssistantItem => ({
  kind: "assistant",
  id,
  model,
  blocks,
  streaming: false,
  stopReason: "stop",
  error: null,
});
const text = (value: string): PiBlock => ({ type: "text", text: value });
const thinking: PiBlock = { type: "thinking", text: "hm" };

const names = modelNames({
  model: { provider: "p", id: "opus", name: "Claude Opus" },
  modelOptions: {
    models: [
      {
        provider: "p",
        id: "haiku",
        name: "Claude Haiku",
        scoped: true,
        defaultLevel: null,
      },
    ],
    defaultModel: null,
    defaultLevel: null,
  },
});

function render(
  items: PiPromptBlock["items"],
  props: Partial<ComponentProps<typeof PromptBlock>> = {},
) {
  const html = renderToString(
    <PiModelNamesContext value={names}>
      <PromptBlock
        block={{
          id: 1,
          prompt: { kind: "user", id: 1, text: "Line one\n  line two" },
          items,
          runs: {},
        }}
        live={false}
        open
        onToggle={vi.fn()}
        onOpenInTerminal={vi.fn()}
        {...props}
      />
    </PiModelNamesContext>,
  );
  return html.replace(/<!-- -->/g, "");
}

it("names Pi and its model once per turn, above its first step", () => {
  const html = render([
    answer(2, "opus", thinking, text("First part")),
    answer(3, "opus", text("Second part")),
  ]);
  expect(html.split(">Pi</span>")).toHaveLength(2);
  expect(html.split("Claude Opus")).toHaveLength(2);
  expect(html.indexOf("Claude Opus")).toBeLessThan(html.indexOf("Thought"));
  expect(html.indexOf("Line one")).toBeLessThan(html.indexOf("Claude Opus"));
});

it("lists several models in order, and an unknown one by its ID", () => {
  const html = render([
    answer(2, "haiku", text("a")),
    answer(3, "gone-1", text("b")),
    answer(4, "haiku", text("c")),
    answer(5, "opus", text("d")),
  ]);
  expect(html).toContain(">Pi</span> · Claude Haiku, gone-1, Claude Opus</");
});

it("names only Pi without a model, and nobody before Pi did something", () => {
  expect(render([answer(2, undefined, text("a"))])).toContain(
    ">Pi</span></span>",
  );
  expect(render([])).not.toContain(">Pi</span>");
  const notice = { kind: "notice", id: 2, notice: "retry" } as const;
  expect(
    render([{ ...notice, status: "active", text: "Retrying" }]),
  ).not.toContain(">Pi</span>");
});

it("leaves a retry to the activity line until it ends", () => {
  const notice = {
    kind: "notice",
    id: 2,
    notice: "retry",
    text: "529",
  } as const;
  expect(render([{ ...notice, status: "active" }])).toMatch(
    /class="[^"]*sr-only[^"]*">529</,
  );
  expect(render([{ ...notice, status: "failed" }])).not.toMatch(
    /class="[^"]*sr-only[^"]*">529</,
  );
});

it("marks the user's message, and offers to copy it and each reply", () => {
  const html = render([answer(2, "opus", text("a"), thinking, text("b"))]);
  expect(html).toContain(">You</span>");
  expect(html).toContain("Line one\n  line two</p>");
  expect(html.match(/aria-label="Copy message"/g)).toHaveLength(1);
  expect(html.match(/aria-label="Copy reply"/g)).toHaveLength(2);
});

it("shows a table whole, without a frame of buttons", () => {
  const table = "| a | b |\n| - | - |\n| 1 | 2 |";
  const html = render([answer(2, "opus", text(table))]);
  expect(html).toContain('data-streamdown="table"');
  expect(html).not.toContain("max-height");
  expect(html).not.toContain("Copy table");
});

it("dims the work but not the reply", () => {
  const html = render([answer(2, "opus", thinking, text("b"))]);
  expect(html.match(/ opacity-70 /g)).toHaveLength(1);
});

it("closes to one line that can still be copied", () => {
  const html = render([answer(2, "opus", text("a"))], { open: false });
  expect(html).toContain('aria-label="Show reply to: Line one');
  expect(html).toContain('aria-label="Copy message"');
  expect(html).not.toContain(">Pi</span>");
  expect(html).not.toContain("Copy reply");
});

it("shows a message without a reply whole", () => {
  const html = render([], { open: false });
  expect(html).not.toContain("aria-expanded=");
  expect(html).toContain("whitespace-pre-wrap");
});
