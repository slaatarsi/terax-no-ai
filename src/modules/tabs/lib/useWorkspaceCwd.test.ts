import { expect, it } from "vitest";
import type { Tab } from "./useTabs";
import { workspaceCwd } from "./useWorkspaceCwd";

const tab = (kind: Tab["kind"], spaceId: string, cwd?: string) =>
  ({ id: 1, kind, spaceId, title: "", cwd }) as unknown as Tab;

const last = new Map([["other", "/other"]]);

it("follows the active terminal or Pi tab", () => {
  for (const kind of ["terminal", "pi"] as const) {
    const active = tab(kind, "terax", "/terax");
    expect(workspaceCwd(active, [active], last, "/home")).toBe("/terax");
  }
});

it("keeps a file tab in the project of its own space", () => {
  const file = tab("markdown", "terax");
  const tabs = [tab("terminal", "other", "/other"), file];
  expect(workspaceCwd(file, tabs, last, "/home")).toBe("/home");

  const pi = tab("pi", "terax", "/terax");
  expect(workspaceCwd(file, [...tabs, pi], last, "/home")).toBe("/terax");

  const used = new Map([...last, ["terax", "/terax/src"]]);
  expect(workspaceCwd(file, [...tabs, pi], used, "/home")).toBe("/terax/src");
});
