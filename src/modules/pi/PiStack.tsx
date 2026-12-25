import { cn } from "@/lib/utils";
import type { PiTab, Tab } from "@/modules/tabs";
import { terminalPiCommand } from "./lib/view";
import { PiPane } from "./PiPane";

type Props = {
  tabs: Tab[];
  activeId: number;
  /** The workspace home, for tool paths that start with `~`. */
  home: string | null;
  onTitle: (id: number, title: string) => void;
  onOpenFile: (path: string) => void;
  /** Starts Pi with `launch` in a terminal and types `command` into it. */
  onOpenInTerminal: (launch: string, cwd: string, command: string) => void;
  onOpenPiTab: (cwd: string, profile: string | null) => void;
  /** Shows the saved sessions of `cwd`. */
  onPickSession: (cwd: string) => void;
};

/** Mounts every Pi tab: unmounting a pane stops its Pi. */
export function PiStack({
  tabs,
  activeId,
  home,
  onTitle,
  onOpenFile,
  onOpenInTerminal,
  onOpenPiTab,
  onPickSession,
}: Props) {
  const piTabs = tabs.filter((t): t is PiTab => t.kind === "pi");
  return (
    <div className="relative h-full w-full">
      {piTabs.map((t) => {
        const visible = t.id === activeId;
        return (
          <div
            key={t.id}
            className={cn(
              "absolute inset-0",
              !visible && "invisible pointer-events-none",
            )}
            aria-hidden={!visible}
          >
            <PiPane
              tabId={t.id}
              spaceId={t.spaceId}
              profile={t.profile}
              sessionId={t.sessionId}
              cwd={t.cwd}
              title={t.title}
              home={home}
              visible={visible}
              onTitle={(title) => onTitle(t.id, title)}
              onOpenFile={onOpenFile}
              onOpenInTerminal={(command) =>
                onOpenInTerminal(terminalPiCommand(t.profile), t.cwd, command)
              }
              onOpenWorktree={(path) => onOpenPiTab(path, t.profile)}
              onPickSession={onPickSession}
            />
          </div>
        );
      })}
    </div>
  );
}
