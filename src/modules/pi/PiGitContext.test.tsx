import type { GitRepoInfo } from "@/lib/native";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useGitContext } from "./lib/gitContext";
import { PiGitContext } from "./PiGitContext";

vi.mock("@/lib/native", () => ({ native: {} }));
vi.mock("./lib/gitContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/gitContext")>()),
  useGitContext: vi.fn(),
}));

function render(repo: Partial<GitRepoInfo> | null) {
  vi.mocked(useGitContext).mockReturnValue(
    repo && {
      repoRoot: "/home/me/work/project",
      branch: "main",
      upstream: null,
      isDetached: false,
      ...repo,
    },
  );
  return renderToString(
    <PiGitContext
      cwd="/home/me/work/project"
      home="/home/me"
      visible
      status="idle"
      onOpenWorktree={vi.fn()}
    />,
  );
}

it("shows the directory, the branch and the worktree button", () => {
  const html = render({ branch: "feat/header" });
  expect(html).toContain('title="/home/me/work/project"');
  expect(html).toContain(">~/work/<");
  expect(html).toContain(">project<");
  expect(html).toContain(">feat/header<");
  expect(html).toContain('aria-label="Worktrees"');
});

it("names a detached HEAD", () => {
  const html = render({ branch: "HEAD", isDetached: true });
  expect(html).toContain(">Detached HEAD<");
  expect(html).not.toContain(">HEAD<");
});

it("shows only the directory outside a repository", () => {
  const html = render(null);
  expect(html).toContain(">project<");
  expect(html).not.toContain("<svg");
  expect(html).not.toContain("Worktrees");
});
