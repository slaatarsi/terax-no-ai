import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import {
  isUnfinished,
  type PiSequenceRun,
  sequenceSummary,
} from "./lib/sequence";
import { CONVERSATION_COLUMN } from "./PiMessage";
import { PiSequenceActions } from "./PiSequenceActions";
import { FOCUS, StateIcon } from "./PiSequenceCard";

/** Only step failures and the end: a live region reads each change aloud. */
function announcement(run: PiSequenceRun): string {
  const failed = run.steps.filter(({ state }) => state === "failed");
  const parts: string[] = [];
  if (failed.length > 0) {
    parts.push(`${failed.map(({ id }) => id).join(", ")} failed`);
  }
  if (run.status !== "running") parts.push(`Sequence: ${sequenceSummary(run)}`);
  return parts.join(". ");
}

type Props = {
  /** The newest one. */
  run: PiSequenceRun;
  onShow: () => void;
};

export function PiSequenceBar({ run, onShow }: Props) {
  const [hidden, setHidden] = useState<PiSequenceRun | null>(null);
  const { status, steps } = run;
  const running = status === "running";
  const shown = status !== "stopped" && isUnfinished(run) && hidden !== run;
  const state = running ? "running" : status === "failed" ? status : "stopped";
  const step = steps.find((step) => step.state === state);
  return (
    <>
      <p role="status" className="sr-only">
        {announcement(run)}
      </p>
      {shown && (
        <div className="shrink-0 border-t border-border/60">
          <div
            className={cn(
              CONVERSATION_COLUMN,
              "flex items-center gap-3 py-1.5 text-xs",
            )}
          >
            <button
              type="button"
              title="Show sequence"
              className={cn(
                FOCUS,
                "flex min-w-0 flex-1 items-center gap-2 text-left",
              )}
              onClick={onShow}
            >
              <StateIcon state={state} />
              <span className="min-w-0 truncate">{sequenceSummary(run)}</span>
              {step && (
                // Gives up all its width before the summary loses any.
                <span className="min-w-0 shrink-[9999] truncate text-muted-foreground">
                  {step.id}
                </span>
              )}
            </button>
            <PiSequenceActions run={run} />
            {!running && (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Hide sequence status"
                title="Hide sequence status"
                onClick={() => setHidden(run)}
              >
                <HugeiconsIcon icon={Cancel01Icon} />
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
