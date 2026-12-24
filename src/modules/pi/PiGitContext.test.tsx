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

function render(
  repo: Partial<GitRepoInfo> | null,
  cwd = "/home/me/work/project",
) {
  vi.mocked(useGitContext).mockReturnValue(
    repo && {
      repoRoot: "/home/me/work/project",
      branch: "main",
      upstream: null,
      isDetached: false,
      ...repo,
    },
  );
  const html = renderToString(
    <PiGitContext
      cwd={cwd}
      home="/home/me"
      visible
      status="idle"
      onOpenWorktree={vi.fn()}
    />,
  );
  return html.replace(/<!-- -->/g, "");
}

it("shows the project, the branch and the worktree button", () => {
  const html = render({ branch: "feat/header" });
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
  expect(html.match(/<svg/g)).toHaveLength(1);
  expect(html).not.toContain("Worktrees");
});

it("shows the subfolder of the repository after its name", () => {
  const html = render({}, "/home/me/work/project/src/app");
  expect(html).toContain(">project</span>/src/app<");
});
