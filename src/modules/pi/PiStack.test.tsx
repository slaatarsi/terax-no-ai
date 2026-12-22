import type { Tab } from "@/modules/tabs";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PiStack } from "./PiStack";

vi.mock("./PiPane", () => ({
  PiPane: (props: { cwd: string; visible: boolean }) =>
    `[${props.cwd} ${props.visible}]`,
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
      />,
    ).match(/\[.*?\]/g);

  expect(render(2)).toEqual(["[/p1 false]", "[/p2 true]", "[/p3 false]"]);
  expect(render(99)).toEqual(["[/p1 false]", "[/p2 false]", "[/p3 false]"]);
});
