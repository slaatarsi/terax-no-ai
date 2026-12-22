import { describe, expect, it, vi } from "vitest";
import type { Tab } from "@/modules/tabs";
import {
  type CommandPaletteActionContext,
  createCommandItems,
} from "./commands";

function terminalTab(id: number): Tab {
  return {
    id,
    kind: "terminal",
    spaceId: "s",
    title: "shell",
    paneTree: { kind: "leaf", id: id * 10 },
    activeLeafId: id * 10,
  } as unknown as Tab;
}

function baseContext(
  over: Partial<CommandPaletteActionContext> = {},
): CommandPaletteActionContext {
  const noop = () => {};
  return {
    tabs: [terminalTab(1)],
    activeId: 1,
    searchTarget: "content" as never,
    explorerRoot: "/workspace",
    home: "/home/me",
    spaces: [],
    activeSpaceId: null,
    openNewTab: noop,
    openNewBlock: noop,
    openNewPrivate: noop,
    openNewEditor: noop,
    openNewPreview: noop,
    openPi: noop,
    openPiTab: noop,
    piTabDisabledReason: undefined,
    resumePi: noop,
    resumePiTab: noop,
    sendToPi: noop,
    openGitGraph: noop,
    toggleSourceControl: noop,
    closeActiveTabOrPane: noop,
    splitPaneRight: noop,
    splitPaneDown: noop,
    focusSearch: noop,
    focusExplorerSearch: noop,
    toggleSidebar: noop,
    toggleHiddenFiles: noop,
    openSettings: noop,
    openKeyboardShortcuts: noop,
    openSpacesOverview: noop,
    newSpace: noop,
    switchSpace: noop,
    ...over,
  };
}

function reasonById(over: Partial<CommandPaletteActionContext>, id: string) {
  const item = createCommandItems(baseContext(over)).find((i) => i.id === id);
  if (!item) throw new Error(`no command item ${id}`);
  return item.disabledReason;
}

describe("createCommandItems", () => {
  it("enables split on a terminal tab below the pane limit", () => {
    expect(reasonById({}, "pane.splitRight")).toBeUndefined();
    expect(reasonById({}, "pane.splitDown")).toBeUndefined();
  });

  it("disables split when there is no terminal tab", () => {
    const editorTab = { ...terminalTab(1), kind: "editor" } as unknown as Tab;
    expect(reasonById({ tabs: [editorTab] }, "pane.splitRight")).toBe(
      "No terminal tab",
    );
  });

  it("disables close on the last tab with a single pane", () => {
    expect(reasonById({}, "tab.close")).toBe("Last tab");
  });

  it("enables close when more than one tab is open", () => {
    expect(
      reasonById({ tabs: [terminalTab(1), terminalTab(2)] }, "tab.close"),
    ).toBeUndefined();
  });

  it("disables content search when there is no searchable view", () => {
    expect(reasonById({ searchTarget: null as never }, "search.focus")).toBe(
      "No searchable view",
    );
  });

  it("disables explorer search when there is no workspace root", () => {
    expect(reasonById({ explorerRoot: null }, "explorer.search")).toBe(
      "No workspace root",
    );
  });

  it("marks the active space as the current one", () => {
    const reason = reasonById(
      { spaces: [{ id: "sp1", name: "One" }], activeSpaceId: "sp1" },
      "spaces.switch.sp1",
    );
    expect(reason).toBe("Current space");
  });

  it("enables Send to Pi only on an editor tab", () => {
    const sendToPi = vi.fn();
    const editorTab = { ...terminalTab(1), kind: "editor" } as unknown as Tab;
    const item = createCommandItems(
      baseContext({ tabs: [editorTab], sendToPi }),
    ).find((i) => i.id === "pi.send");

    expect(item).toMatchObject({ title: "Send to Pi", shortcutId: "pi.send" });
    expect(item?.disabledReason).toBeUndefined();
    item?.run();
    expect(sendToPi).toHaveBeenCalledOnce();

    expect(reasonById({}, "pi.send")).toBe("No editor tab");
  });

  it("opens a Pi tab unless a reason disables it", () => {
    const openPiTab = vi.fn();
    const item = createCommandItems(baseContext({ openPiTab })).find(
      (i) => i.id === "pi.newTab",
    );
    expect(item).toMatchObject({ title: "New Pi tab", group: "Tabs" });
    expect(item?.disabledReason).toBeUndefined();
    item?.run();
    expect(openPiTab).toHaveBeenCalledOnce();

    expect(
      reasonById({ piTabDisabledReason: "Not available in WSL" }, "pi.newTab"),
    ).toBe("Not available in WSL");
  });

  it("resumes in a Pi tab unless a reason disables it", () => {
    const resumePiTab = vi.fn();
    const item = createCommandItems(baseContext({ resumePiTab })).find(
      (i) => i.id === "pi.resumeTab",
    );
    expect(item).toMatchObject({ title: "Resume in Pi tab...", group: "Tabs" });
    expect(item?.disabledReason).toBeUndefined();
    item?.run();
    expect(resumePiTab).toHaveBeenCalledOnce();

    expect(
      reasonById(
        { piTabDisabledReason: "Not available in WSL" },
        "pi.resumeTab",
      ),
    ).toBe("Not available in WSL");
  });

  it("offers opening Pi and resuming a Pi session", () => {
    const openPi = vi.fn();
    const resumePi = vi.fn();
    const items = createCommandItems(baseContext({ openPi, resumePi }));
    const open = items.find((i) => i.id === "pi.open");
    const resume = items.find((i) => i.id === "pi.resume");

    expect(open).toMatchObject({
      title: "Open Pi",
      group: "Tabs",
      shortcutId: "pi.open",
    });
    expect(resume).toMatchObject({
      title: "Resume Pi session",
      group: "Tabs",
    });

    open?.run();
    expect(openPi).toHaveBeenCalledOnce();
    expect(resumePi).not.toHaveBeenCalled();
    resume?.run();
    expect(resumePi).toHaveBeenCalledOnce();
    expect(openPi).toHaveBeenCalledOnce();
  });
});
