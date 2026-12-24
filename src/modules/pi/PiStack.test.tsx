import type { Tab } from "@/modules/tabs";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PiStack } from "./PiStack";

type PaneProps = {
  cwd: string;
  visible: boolean;
  onOpenInTerminal: (command: string) => void;
  onOpenWorktree: (path: string) => void;
  onPickSession: (cwd: string) => void;
};
const panes: PaneProps[] = [];

vi.mock("./PiPane", () => ({
  PiPane: (props: PaneProps) => {
    panes.push(props);
    return `[${props.cwd} ${props.visible}]`;
  },
}));

function piTab(id: number, spaceId: string): Tab {
  return {
    id,
    kind: "pi",
    spaceId,
    title: "Pi",
    cwd: `/p${id}`,
    profile: null,
    sessionId: null,
  };
}

it("keeps the Pi tabs of every space mounted and shows only the active one", () => {
  const tabs = [piTab(1, "a"), piTab(2, "a"), piTab(3, "b")];
  const render = (activeId: number) =>
    renderToString(
      <PiStack
        tabs={tabs}
        activeId={activeId}
        home={null}
        onTitle={() => {}}
        onOpenFile={() => {}}
        onOpenInTerminal={() => {}}
        onOpenPiTab={() => {}}
        onPickSession={() => {}}
      />,
    ).match(/\[.*?\]/g);

  expect(render(2)).toEqual(["[/p1 false]", "[/p2 true]", "[/p3 false]"]);
  expect(render(99)).toEqual(["[/p1 false]", "[/p2 false]", "[/p3 false]"]);
});

it("opens a command in the folder and profile of its tab, without a session", () => {
  panes.length = 0;
  const onOpenInTerminal = vi.fn();
  renderToString(
    <PiStack
      tabs={[
        piTab(1, "a"),
        { ...piTab(2, "a"), profile: "pi-work", sessionId: "s1" } as Tab,
      ]}
      activeId={1}
      home={null}
      onTitle={() => {}}
      onOpenFile={() => {}}
      onOpenInTerminal={onOpenInTerminal}
      onOpenPiTab={() => {}}
      onPickSession={() => {}}
    />,
  );
  for (const pane of panes) pane.onOpenInTerminal("/mcp");
  expect(onOpenInTerminal.mock.calls).toEqual([
    ["pi --no-session", "/p1", "/mcp"],
    ["pi-work --no-session", "/p2", "/mcp"],
  ]);
});

it("opens a worktree with the profile of its tab", () => {
  panes.length = 0;
  const onOpenPiTab = vi.fn();
  renderToString(
    <PiStack
      tabs={[
        piTab(1, "a"),
        { ...piTab(2, "a"), profile: "pi-work", sessionId: "s1" } as Tab,
      ]}
      activeId={1}
      home={null}
      onTitle={() => {}}
      onOpenFile={() => {}}
      onOpenInTerminal={() => {}}
      onOpenPiTab={onOpenPiTab}
      onPickSession={() => {}}
    />,
  );
  for (const pane of panes) pane.onOpenWorktree("/worktree");
  expect(onOpenPiTab.mock.calls).toEqual([
    ["/worktree", null],
    ["/worktree", "pi-work"],
  ]);
});

it("picks a session in the folder of its tab", () => {
  panes.length = 0;
  const onPickSession = vi.fn();
  renderToString(
    <PiStack
      tabs={[piTab(1, "a"), piTab(2, "a")]}
      activeId={1}
      home={null}
      onTitle={() => {}}
      onOpenFile={() => {}}
      onOpenInTerminal={() => {}}
      onOpenPiTab={() => {}}
      onPickSession={onPickSession}
    />,
  );
  for (const pane of panes) pane.onPickSession(pane.cwd);
  expect(onPickSession.mock.calls).toEqual([["/p1"], ["/p2"]]);
});
