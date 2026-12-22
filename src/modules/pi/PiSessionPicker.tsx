import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useEffect, useState } from "react";
import {
  filterSessions,
  listPiSessions,
  type PiSavedSession,
  relativeTime,
  sessionLabel,
} from "./lib/sessions";
import { errorText } from "./lib/view";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cwd: string;
  onSelect: (sessionId: string) => void;
};

export function PiSessionPicker({ open, onOpenChange, cwd, onSelect }: Props) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Resume in Pi tab"
      description="Pick a Pi session of this folder to continue."
    >
      <SessionLoader
        cwd={cwd}
        onSelect={(id) => {
          onOpenChange(false);
          onSelect(id);
        }}
      />
    </CommandDialog>
  );
}

/** Mounted only while the dialog is open, so every opening reads the list again. */
function SessionLoader({ cwd, onSelect }: Pick<Props, "cwd" | "onSelect">) {
  const [sessions, setSessions] = useState<PiSavedSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let live = true;
    setSessions(null);
    setError(null);
    listPiSessions(cwd).then(
      (list) => {
        if (live) setSessions(list);
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [cwd]);

  return (
    <PiSessionPickerView
      sessions={sessions}
      error={error}
      query={query}
      onQueryChange={setQuery}
      onSelect={onSelect}
    />
  );
}

type ViewProps = {
  /** `null` while loading. */
  sessions: PiSavedSession[] | null;
  error: string | null;
  query: string;
  onQueryChange: (query: string) => void;
  onSelect: (sessionId: string) => void;
};

export function PiSessionPickerView({
  sessions,
  error,
  query,
  onQueryChange,
  onSelect,
}: ViewProps) {
  const matches = filterSessions(sessions ?? [], query);
  const now = Date.now();
  return (
    <Command shouldFilter={false} loop>
      <CommandInput
        value={query}
        onValueChange={onQueryChange}
        placeholder="Search Pi sessions..."
        autoFocus
      />
      {error !== null ? (
        <p
          role="alert"
          className="px-4 py-6 text-center text-sm break-words text-destructive"
        >
          {`Could not list Pi sessions: ${error}`}
        </p>
      ) : matches.length === 0 ? (
        <p
          role="status"
          className="px-4 py-6 text-center text-sm text-muted-foreground"
        >
          {sessions === null
            ? "Loading sessions..."
            : sessions.length === 0
              ? "No Pi sessions in this folder"
              : "No matching sessions"}
        </p>
      ) : null}
      <CommandList>
        {matches.length > 0 && (
          <CommandGroup>
            {matches.map((session) => (
              <CommandItem
                key={session.id}
                value={session.id}
                onSelect={() => onSelect(session.id)}
              >
                <span className="truncate">{sessionLabel(session)}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  {relativeTime(session.modifiedMs, now)}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
