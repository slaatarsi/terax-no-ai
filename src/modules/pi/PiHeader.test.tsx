import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PiConversation } from "./lib/conversation";
import { PiHeader } from "./PiHeader";

type Item = { children: ReactNode; disabled?: boolean; onSelect: () => void };
const items: Item[] = [];

vi.mock("@/lib/native", () => ({ native: {} }));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}));
// The real content is in a portal, which does not render here.
vi.mock("@/components/ui/dropdown-menu", () => {
  const Pass = ({ children }: { children: ReactNode }) => children;
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuTrigger: Pass,
    DropdownMenuItem: (props: Item) => {
      items.push(props);
      return props.children;
    },
  };
});

const onSend = vi.fn();
const writeText = vi.fn();

function render(status: PiConversation["status"] = "idle", canReload = true) {
  return renderToString(
    <PiHeader
      cwd="/work/project"
      home={null}
      visible
      status={status}
      canReload={canReload}
      onReload={vi.fn()}
      onOpenWorktree={vi.fn()}
      onSend={onSend}
      onPickSession={vi.fn()}
    />,
  );
}

function isDisabled(html: string, label: string) {
  const button = html
    .match(/<button[^>]*>/g)
    ?.find((tag) => tag.includes(`aria-label="${label}"`));
  expect(button).toBeDefined();
  return !!button?.includes('disabled=""');
}

beforeEach(() => {
  items.length = 0;
  vi.resetAllMocks();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
});
afterEach(() => vi.unstubAllGlobals());

it("names the buttons and lists the actions", () => {
  const html = render();
  expect(html).toContain('aria-label="New session"');
  expect(html).toContain('aria-label="Reload Pi"');
  expect(html).toContain('aria-label="Session history"');
  expect(html).toContain('aria-label="More"');
  for (const text of ["Compact conversation", "Copy folder path"])
    expect(html).toContain(text);
});

it.each(["starting", "running", "exited"] as const)(
  "offers only the folder path while Pi is %s",
  (status) => {
    const html = render(status);
    expect(items.map(({ disabled }) => !!disabled)).toEqual([true, false]);
    expect(isDisabled(html, "New session")).toBe(true);
  },
);

it.each([true, false])("offers the reload only if it can: %s", (can) => {
  expect(isDisabled(render("idle", can), "Reload Pi")).toBe(!can);
});

it("runs the commands and copies the path", async () => {
  expect(isDisabled(render(), "New session")).toBe(false);
  expect(items.some(({ disabled }) => disabled)).toBe(false);
  for (const { onSelect } of items) await onSelect();
  expect(onSend.mock.calls).toEqual([["/compact"]]);
  expect(writeText).toHaveBeenCalledWith("/work/project");
  expect(toast.error).not.toHaveBeenCalled();
});

it("shows errors as a toast", async () => {
  onSend.mockRejectedValue(new Error("Already compacted"));
  writeText.mockRejectedValue(new Error("denied"));
  render();
  for (const { onSelect } of items) await onSelect();
  expect(vi.mocked(toast.error).mock.calls).toEqual([
    ["Already compacted"],
    ["Could not copy the folder path"],
  ]);
});
