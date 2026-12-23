import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import type { PiConversation } from "./lib/conversation";
import {
  applyBlocker,
  changeMcpServers,
  isServerOn,
  missedChanges,
  type PiMcpChange,
  type PiMcpServer,
  pendingChanges,
  requestMcpServers,
  serverCounts,
  serverStateText,
  toggleChange,
} from "./lib/mcpServers";
import { errorText, type PiRequest } from "./lib/view";

const AMBER = "text-amber-600 dark:text-amber-400";

/** Longer than the event batcher holds back the report before an answer. */
const REPORT_DELAY_MS = 100;

async function withReport(work: Promise<void>): Promise<void> {
  await work;
  await new Promise((resolve) => setTimeout(resolve, REPORT_DELAY_MS));
}

type Props = {
  conversation: PiConversation;
  /** The adapter's own footer text, shown until its first report. */
  statusText: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gets the focus when the menu closes; null for the button. */
  focusBackRef: RefObject<HTMLElement | null>;
  onRequest: PiRequest;
  onOpenInTerminal: (command: string) => void;
};

export function PiMcpMenu({
  conversation,
  statusText,
  open,
  onOpenChange,
  focusBackRef,
  onRequest,
  onOpenInTerminal,
}: Props) {
  const { status, commands } = conversation;
  const servers = conversation.mcp?.servers ?? [];
  const serversRef = useRef(servers);
  serversRef.current = servers;
  const [staged, setStaged] = useState<PiMcpChange[]>([]);
  const [applying, setApplying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = pendingChanges(staged, servers);

  useEffect(() => {
    if (status === "exited") setStaged([]);
  }, [status]);

  const load = async () => {
    setError(null);
    try {
      if (!commands.some(({ name }) => name === "mcp-adapter")) {
        throw new Error("Pi does not have the command /mcp-adapter");
      }
      await withReport(requestMcpServers(onRequest));
      setLoaded(true);
    } catch (e) {
      setError(errorText(e));
    }
  };
  // Pi lists its commands a moment after its start.
  const canLoad = open && commands.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per opening, not on each new list of commands
  useEffect(() => {
    if (canLoad) void load();
  }, [canLoad]);

  const apply = async () => {
    setApplying(true);
    try {
      await withReport(changeMcpServers(onRequest, changes));
      setStaged([]);
      for (const { name, enabled } of missedChanges(
        changes,
        serversRef.current,
      )) {
        toast.error(`${name} is still ${enabled ? "off" : "on"}`);
      }
    } catch (e) {
      toast.error("Pi did not apply the changes", {
        description: errorText(e),
      });
    } finally {
      setApplying(false);
    }
  };

  const { on, total, failed, needsAuth } = serverCounts(servers);
  const notes = [
    failed > 0 && { text: `${failed} failed`, color: "text-destructive" },
    needsAuth > 0 && { text: "sign-in needed", color: AMBER },
    changes.length > 0 && { text: `${changes.length} not applied`, color: "" },
  ].filter((note) => note !== false);
  const label =
    total > 0
      ? [
          `MCP servers: ${on} of ${total} on`,
          ...notes.map(({ text }) => text),
        ].join(", ")
      : statusText;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          size="xs"
          variant="ghost"
          disabled={status !== "idle" && status !== "running"}
          aria-label={label}
          title={label}
          className="max-w-full min-w-0 gap-1 rounded-md px-1.5 text-[length:inherit]"
        >
          <span className="truncate tabular-nums">
            {total > 0 ? `MCP ${on} of ${total}` : statusText}
            {notes.map(({ text, color }) => (
              <span key={text} className={color}>
                , {text}
              </span>
            ))}
          </span>
          <HugeiconsIcon icon={Settings01Icon} size={12} className="shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        collisionPadding={8}
        aria-label="MCP servers"
        className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1rem)] p-0"
        onOpenAutoFocus={(event) => {
          // Not a control: a held Enter from the prompt box would press it.
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onInteractOutside={() => {
          focusBackRef.current = null;
        }}
        onCloseAutoFocus={(event) => {
          if (!focusBackRef.current) return;
          event.preventDefault();
          focusBackRef.current.focus();
          focusBackRef.current = null;
        }}
      >
        <PiMcpServers
          servers={servers}
          changes={changes}
          loaded={loaded}
          error={error}
          applying={applying}
          blocker={applyBlocker(conversation, changes.length)}
          onToggle={(server) => setStaged(toggleChange(changes, server))}
          onApply={() => void apply()}
          onUndo={() => setStaged([])}
          onRetry={() => void load()}
          onOpenInTerminal={() => onOpenInTerminal("/mcp-adapter")}
        />
      </PopoverContent>
    </Popover>
  );
}

type ServersProps = {
  servers: PiMcpServer[];
  changes: PiMcpChange[];
  loaded: boolean;
  error: string | null;
  applying: boolean;
  /** Why nothing can be applied now. */
  blocker: string | null;
  onToggle: (server: PiMcpServer) => void;
  onApply: () => void;
  onUndo: () => void;
  onRetry: () => void;
  onOpenInTerminal: () => void;
};

export function PiMcpServers({
  servers,
  changes,
  loaded,
  error,
  applying,
  blocker,
  onToggle,
  onApply,
  onUndo,
  onRetry,
  onOpenInTerminal,
}: ServersProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  // The pressed button goes away or is disabled, which would lose the focus.
  const keepFocus = (action: () => void) => () => {
    rootRef.current?.focus();
    action();
  };
  const count = changes.length;
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="flex min-h-0 flex-col text-xs outline-none"
    >
      <div className="flex shrink-0 items-baseline justify-between gap-2 px-4 pt-3 pb-2">
        <span className="font-semibold">MCP servers</span>
        <span className="text-muted-foreground">For this project</span>
      </div>
      {servers.length > 0 ? (
        <ul className="max-h-80 min-h-0 overflow-x-hidden overflow-y-auto border-y border-border/60 py-1">
          {servers.map((server) => (
            <ServerRow
              key={server.name}
              server={server}
              change={changes.find(({ name }) => name === server.name)}
              locked={applying}
              onToggle={() => onToggle(server)}
            />
          ))}
        </ul>
      ) : (
        error === null && (
          <p
            role="status"
            className="flex items-center gap-2 px-4 py-2 text-muted-foreground"
          >
            {loaded ? (
              "No MCP servers are set up. Add one in the adapter's own screen."
            ) : (
              <>
                <Spinner className="size-3" />
                Loading servers
              </>
            )}
          </p>
        )
      )}
      {error !== null && (
        <div
          role="alert"
          className="flex shrink-0 items-start justify-between gap-2 px-4 pt-2"
        >
          <span className="min-w-0 text-destructive select-text [overflow-wrap:anywhere]">
            {error}
          </span>
          <Button size="xs" variant="outline" onClick={keepFocus(onRetry)}>
            Try again
          </Button>
        </div>
      )}
      <div className="flex shrink-0 flex-col gap-2 px-4 pt-2 pb-3">
        {servers.length > 0 && (
          <p role="status" className="text-muted-foreground">
            {(!applying && blocker) || "Applying reloads Pi's extensions."}
          </p>
        )}
        <div className="flex items-center gap-1">
          {servers.length > 0 && (
            <Button
              size="xs"
              disabled={applying || blocker !== null}
              onClick={keepFocus(onApply)}
            >
              {applying ? (
                <>
                  <Spinner className="size-3" />
                  Applying
                </>
              ) : (
                `Apply${count ? ` ${count} change${count === 1 ? "" : "s"}` : ""}`
              )}
            </Button>
          )}
          {count > 0 && !applying && (
            <Button size="xs" variant="ghost" onClick={keepFocus(onUndo)}>
              Undo
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto"
            onClick={onOpenInTerminal}
          >
            Open in terminal
          </Button>
        </div>
      </div>
    </div>
  );
}

function ServerRow({
  server,
  change,
  locked,
  onToggle,
}: {
  server: PiMcpServer;
  change: PiMcpChange | undefined;
  locked: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  const { name, status } = server;
  const blocked = status === "blocked";
  return (
    <li>
      <label
        htmlFor={id}
        className={cn(
          "flex items-center gap-3 px-4 py-1.5",
          !blocked && !locked && "hover:bg-accent",
        )}
      >
        <span className="min-w-0 flex-1">
          <span title={name} className="block truncate font-medium">
            {name}
          </span>
          <span
            id={`${id}-state`}
            className={cn(
              "block text-muted-foreground [overflow-wrap:anywhere]",
              status === "failed" && "text-destructive",
              status === "needs-auth" && AMBER,
            )}
          >
            {serverStateText(server, change)}
          </span>
        </span>
        <Switch
          id={id}
          size="sm"
          aria-label={name}
          aria-describedby={`${id}-state`}
          checked={change?.enabled ?? isServerOn(server)}
          disabled={blocked || locked}
          onCheckedChange={onToggle}
        />
      </label>
    </li>
  );
}
