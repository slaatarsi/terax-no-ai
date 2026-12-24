import { type GitBranchEntry, type GitRepoInfo, native } from "@/lib/native";
import { normalizePath } from "@/modules/explorer/lib/gitStatusUtils";
import { useEffect, useState } from "react";
import type { PiConversation } from "./conversation";

export type PiWorktree = { path: string; branch: string; current: boolean };

type Repo = Pick<GitRepoInfo, "repoRoot" | "branch" | "isDetached">;

export function branchLabel(repo: Repo): string {
  return repo.isDetached ? "Detached HEAD" : repo.branch;
}

/** The name of the project, and the subfolder of it that holds `cwd`. */
export function projectLabel(
  cwd: string,
  repo: Pick<GitRepoInfo, "repoRoot"> | null,
): { name: string; subfolder: string } {
  const path = normalizePath(cwd);
  const root = normalizePath(repo?.repoRoot ?? cwd);
  // Git resolves links, so the root may lie on another path than `cwd`.
  const inside = pathKey(path).startsWith(`${pathKey(root)}/`);
  const project = inside ? root : path;
  return {
    name: project.slice(project.lastIndexOf("/") + 1) || cwd,
    subfolder: inside ? path.slice(root.length + 1) : "",
  };
}

function pathKey(path: string): string {
  const normalized = normalizePath(path);
  const windowsPath = /^([a-z]:|\/\/)/i.test(normalized);
  return windowsPath ? normalized.toLowerCase() : normalized;
}

/** Git lists the current worktree only when HEAD is detached, so it comes from `repo`. */
export function worktreeRows(
  repo: Repo,
  branches: GitBranchEntry[],
): PiWorktree[] {
  const currentKey = pathKey(repo.repoRoot);
  const rows = [
    { path: repo.repoRoot, branch: branchLabel(repo), current: true },
  ];
  for (const { kind, name, worktreePath } of branches) {
    if (kind !== "worktree" || !worktreePath) continue;
    if (pathKey(worktreePath) === currentKey) continue;
    rows.push({ path: worktreePath, branch: name, current: false });
  }
  return rows;
}

/** The repository of `cwd`; null outside one, before the first lookup and when git fails. */
export function useGitContext(
  cwd: string,
  visible: boolean,
  status: PiConversation["status"],
): GitRepoInfo | null {
  const [repo, setRepo] = useState<GitRepoInfo | null>(null);

  // Reruns on every status change: Pi may have switched branches during a run.
  useEffect(() => {
    // Git rejects the folder until the start of Pi has authorized it.
    if (!visible || status === "starting") return;
    let latest = 0;
    const lookUp = async () => {
      const id = ++latest;
      const found = await native.gitResolveRepo(cwd).catch(() => null);
      if (id === latest) setRepo(found);
    };
    void lookUp();
    window.addEventListener("focus", lookUp);
    return () => {
      latest = -1;
      window.removeEventListener("focus", lookUp);
    };
  }, [cwd, visible, status]);

  return repo;
}
