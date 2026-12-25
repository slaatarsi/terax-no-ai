import { type ComponentProps, createRef } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PiAttachments } from "./PiAttachments";
import { PiPromptBox } from "./PiPromptBox";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));
vi.mock("@/modules/workspace", () => ({ currentWorkspaceEnv: vi.fn() }));
vi.mock("@/modules/markdown/markdown-code", () => ({ MarkdownCode: "code" }));

const render = (status: ComponentProps<typeof PiPromptBox>["status"]) =>
  renderToString(
    <PiPromptBox
      inputRef={createRef()}
      status={status}
      placeholder="Words for the state"
      above={null}
      toolbar={<i>left part</i>}
      cwd="C:/work/project"
      visible
      overlayOpen={false}
      editorText={null}
      onRequest={vi.fn()}
      onSend={vi.fn()}
      onStop={vi.fn()}
    />,
  );

it("shows the text, then the toolbar with send at its end", () => {
  const html = render("idle");
  const order = [
    "Words for the state",
    "left part",
    'aria-label="Send prompt"',
  ];
  const places = order.map((text) => html.indexOf(text));
  expect(places).not.toContain(-1);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(html).not.toContain("Stop Pi");
  expect(html).not.toContain("Esc");
});

it("offers stopping and names steering while Pi runs", () => {
  const html = render("running");
  expect(html).toContain('aria-label="Stop Pi"');
  expect(html).toMatch(/>Esc<.*> to stop</);
  expect(html).toContain('title="Send prompt to steer the current run"');
  const button = html.match(/<button[^>]*aria-label="Send prompt"[^>]*>/)?.[0];
  const [self, steer] =
    button?.match(/aria-labelledby="([^"]+)"/)?.[1].split(" ") ?? [];
  expect(button).toContain(` id="${self}"`);
  expect(html).toContain(
    `<span id="${steer}" class="sr-only">to steer the current run</span>`,
  );
});

it("has buttons for images and commands", () => {
  const html = render("idle");
  expect(html).toMatch(/<input type="file" accept="image\/\*" multiple=""/);
  expect(html).toContain('aria-label="Add images"');
  expect(html).toContain('aria-label="Commands"');
  expect(html).not.toContain("Attached images");
});

it("shows each image with a remove button, and images being saved", () => {
  const show = (names: string[], saving: boolean) =>
    renderToString(
      <PiAttachments
        images={names.map((name) => ({ path: name, file: new File([], name) }))}
        saving={saving}
        onRemove={vi.fn()}
      />,
    );
  const html = show(["a.png", "b.png"], false);
  expect(html).toContain('aria-label="Enlarge a.png"');
  expect(html).toContain('aria-label="Remove a.png"');
  expect(html).toContain('aria-label="Remove b.png"');
  expect(html).not.toContain("Adding images");
  expect(show([], true)).toContain('aria-label="Adding images"');
  expect(show([], false)).toBe("");
});
