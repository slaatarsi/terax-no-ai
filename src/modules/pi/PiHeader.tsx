import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Add01Icon,
  CopyIcon,
  HistoryIcon,
  MoreHorizontalIcon,
  PackageIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";
import { toast } from "sonner";
import { errorText } from "./lib/view";
import { PiGitContext } from "./PiGitContext";
import type { PiPromptBox } from "./PiPromptBox";

type Props = ComponentProps<typeof PiGitContext> &
  Pick<ComponentProps<typeof PiPromptBox>, "onSend"> & {
    canReload: boolean;
    onReload: () => void;
    onPickSession: (cwd: string) => void;
  };

export function PiHeader({
  canReload,
  onSend,
  onReload,
  onPickSession,
  ...context
}: Props) {
  const { cwd, status } = context;
  // `runBuiltinCommand` refuses `/new` and `/compact` in every other status.
  const refused = status !== "idle";

  const run = async (command: string) => {
    try {
      await onSend(command);
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(cwd);
      toast("Folder path copied");
    } catch {
      toast.error("Could not copy the folder path");
    }
  };

  return (
    <header className="flex h-9 shrink-0 items-center gap-1 border-b border-border/60 px-4 text-xs text-muted-foreground">
      <PiGitContext {...context} />
      <div className="ml-auto flex shrink-0 items-center gap-1 pl-2">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="New session"
          title="New session"
          className="rounded-md"
          disabled={refused}
          onClick={() => run("/new")}
        >
          <HugeiconsIcon icon={Add01Icon} className="size-3.5" />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Reload Pi"
          title="Reload Pi and resume this chat"
          className="rounded-md"
          disabled={!canReload}
          onClick={onReload}
        >
          <HugeiconsIcon icon={RefreshIcon} className="size-3.5" />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Session history"
          title="Session history"
          className="rounded-md"
          onClick={() => onPickSession(cwd)}
        >
          <HugeiconsIcon icon={HistoryIcon} className="size-3.5" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="More"
              title="More"
              className="rounded-md"
            >
              <HugeiconsIcon icon={MoreHorizontalIcon} className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem
              disabled={refused}
              onSelect={() => run("/compact")}
            >
              <HugeiconsIcon icon={PackageIcon} />
              Compact conversation
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={copyPath}>
              <HugeiconsIcon icon={CopyIcon} />
              Copy folder path
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
