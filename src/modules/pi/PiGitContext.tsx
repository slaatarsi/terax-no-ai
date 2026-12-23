import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { homeRelativePath } from "@/lib/homeRelativePath";
import { type GitBranchEntry, type GitRepoInfo, native } from "@/lib/native";
import {
  Folder01Icon,
  FolderGitTwoIcon,
  GitBranchIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef, useState } from "react";
import type { PiConversation } from "./lib/conversation";
import { branchLabel, useGitContext, worktreeRows } from "./lib/gitContext";

type Props = {
  cwd: string;
  home: string | null;
  visible: boolean;
  status: PiConversation["status"];
  onOpenWorktree: (path: string) => void;
};

export function PiGitContext({
  cwd,
  home,
  visible,
  status,
  onOpenWorktree,
}: Props) {
  const repo = useGitContext(cwd, visible, status);
  const path = homeRelativePath(cwd, home);
  const lastFolder = path.lastIndexOf("/", path.length - 2) + 1;
  return (
    <>
      <span className="flex min-w-0 text-foreground" title={cwd}>
        {/* The parents give way long before the last folder does. */}
        <span className="shrink-[999] truncate">
          {path.slice(0, lastFolder)}
        </span>
        <span className="truncate">{path.slice(lastFolder)}</span>
      </span>
      {repo && (
        <>
          <span
            className="flex min-w-0 items-center gap-1"
            title={branchLabel(repo)}
          >
            <HugeiconsIcon
              icon={GitBranchIcon}
              size={12}
              className="shrink-0"
            />
            <span className="truncate">{branchLabel(repo)}</span>
          </span>
          <WorktreeMenu repo={repo} home={home} onOpen={onOpenWorktree} />
        </>
      )}
    </>
  );
}

type Listing = { branches: GitBranchEntry[] } | { error: string } | null;

function WorktreeMenu({
  repo,
  home,
  onOpen,
}: {
  repo: GitRepoInfo;
  home: string | null;
  onOpen: (path: string) => void;
}) {
  const [listing, setListing] = useState<Listing>(null);
  const requestRef = useRef(0);

  const load = async () => {
    const id = ++requestRef.current;
    setListing(null);
    const result: Listing = await native
      .gitListBranches(repo.repoRoot)
      .catch((e) => ({ error: String(e) }));
    if (id === requestRef.current) setListing(result);
  };

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) void load();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Worktrees"
          title="Worktrees"
          className="-mx-1.5 -my-1 shrink-0 rounded-md"
        >
          <HugeiconsIcon icon={FolderGitTwoIcon} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/85">
          Worktrees
        </DropdownMenuLabel>
        {listing === null ? (
          <div className="flex items-center gap-2 px-3 py-3 text-[11px] text-muted-foreground">
            <Spinner className="size-3" />
            Loading worktrees…
          </div>
        ) : "error" in listing ? (
          <div
            role="alert"
            className="px-3 py-3 text-[11px] leading-snug text-destructive"
          >
            {listing.error}
          </div>
        ) : (
          <DropdownMenuGroup>
            {worktreeRows(repo, listing.branches).map(
              ({ path, branch, current }) => (
                <DropdownMenuItem
                  key={path}
                  disabled={current}
                  aria-current={current || undefined}
                  onSelect={() => onOpen(path)}
                  className="gap-2 text-[12px]"
                >
                  <HugeiconsIcon
                    icon={current ? Tick02Icon : Folder01Icon}
                    size={14}
                    className="shrink-0 text-muted-foreground"
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{branch}</span>
                    <span
                      className="truncate text-[10px] text-muted-foreground"
                      title={path}
                    >
                      {homeRelativePath(path, home)}
                    </span>
                  </span>
                </DropdownMenuItem>
              ),
            )}
          </DropdownMenuGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
