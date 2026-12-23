import type { GitBranchEntry } from "@/lib/native";
import { homeRelativePath } from "@/lib/homeRelativePath";
import { expect, it, vi } from "vitest";
import { worktreeRows } from "./gitContext";

vi.mock("@/lib/native", () => ({ native: {} }));

function entry(name: string, worktreePath: string | null): GitBranchEntry {
  return {
    name,
    kind: worktreePath ? "worktree" : "local",
    worktreePath,
    isHead: false,
    isDetached: false,
  };
}
const on = (repoRoot: string, branch = "main") => ({
  repoRoot,
  branch,
  isDetached: branch === "HEAD",
});
const current = (path: string, branch = "main") => ({
  path,
  branch,
  current: true,
});

it("lists the current worktree first, then the others without plain branches", () => {
  expect(
    worktreeRows(on("/repo"), [
      entry("main", null),
      entry("other", null),
      entry("feat", "/repo.worktrees/feat"),
    ]),
  ).toEqual([
    current("/repo"),
    { path: "/repo.worktrees/feat", branch: "feat", current: false },
  ]);
});

it("lists only the current worktree when there is no other", () => {
  expect(worktreeRows(on("/repo"), [entry("main", null)])).toEqual([
    current("/repo"),
  ]);
});

it("lists a detached current worktree once, although git lists it too", () => {
  expect(
    worktreeRows(on("/repo", "HEAD"), [
      entry("(detached @ abc1234)", "/repo"),
      entry("main", "/main"),
    ]),
  ).toEqual([
    current("/repo", "Detached HEAD"),
    { path: "/main", branch: "main", current: false },
  ]);
});

it("ignores separators, trailing slashes and letter case of Windows paths", () => {
  expect(
    worktreeRows(on("C:\\Work\\Repo", "HEAD"), [
      entry("(detached @ abc1234)", "c:/work/repo/"),
    ]),
  ).toHaveLength(1);
});

it("keeps Unix paths that differ only in letter case apart", () => {
  expect(
    worktreeRows(on("/work/Repo"), [entry("feat", "/work/repo")]),
  ).toHaveLength(2);
});

it.each([
  ["/home/user", "/home/user", "~"],
  ["/home/user/a/b", "/home/user", "~/a/b"],
  ["C:\\Users\\user\\a", "C:\\Users\\user", "~/a"],
  ["/home/user2/a", "/home/user", "/home/user2/a"],
  ["C:\\work\\a", null, "C:/work/a"],
])("shortens %s with home %s", (path, home, expected) => {
  expect(homeRelativePath(path, home)).toBe(expected);
});
