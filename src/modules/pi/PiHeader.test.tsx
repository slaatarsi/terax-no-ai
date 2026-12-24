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

function render(status: PiConversation["status"] = "idle") {
  return renderToString(
    <PiHeader
      cwd="/work/project"
      home={null}
      visible
      status={status}
      onOpenWorktree={vi.fn()}
      onSend={onSend}
      onPickSession={vi.fn()}
    />,
  );
}

beforeEach(() => {
  items.length = 0;
  vi.resetAllMocks();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
});
afterEach(() => vi.unstubAllGlobals());

it("names both buttons and lists the actions", () => {
  const html = render();
  expect(html).toContain('aria-label="Session history"');
  expect(html).toContain('aria-label="More"');
  for (const text of [
    "New session",
    "Compact conversation",
    "Copy folder path",
  ])
    expect(html).toContain(text);
});

it.each(["starting", "running", "exited"] as const)(
  "offers only the folder path while Pi is %s",
  (status) => {
    render(status);
    expect(items.map(({ disabled }) => !!disabled)).toEqual([
      true,
      true,
      false,
    ]);
  },
);

it("runs the commands and copies the path", async () => {
  render();
  expect(items.some(({ disabled }) => disabled)).toBe(false);
  for (const { onSelect } of items) await onSelect();
  expect(onSend.mock.calls).toEqual([["/new"], ["/compact"]]);
  expect(writeText).toHaveBeenCalledWith("/work/project");
  expect(toast.error).not.toHaveBeenCalled();
});

it("shows errors as a toast", async () => {
  onSend.mockRejectedValue(new Error("Already compacted"));
  writeText.mockRejectedValue(new Error("denied"));
  render();
  for (const { onSelect } of items.slice(1)) await onSelect();
  expect(vi.mocked(toast.error).mock.calls).toEqual([
    ["Already compacted"],
    ["Could not copy the folder path"],
  ]);
});
