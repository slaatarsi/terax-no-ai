import { Button } from "@/components/ui/button";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutEffect, useRef, useState } from "react";
import {
  isUnfinished,
  type PiSequenceRun,
  type PiSequenceStep,
  sequenceSummary,
} from "./lib/sequence";
import { PiPanelRow, PiPromptPanel } from "./PiPromptPanel";
import { PiSequenceActions } from "./PiSequenceActions";
import { Elapsed, STATES } from "./PiSequenceCard";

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

/** What a spec or a lane does now, or how it ended. */
function stepDetail({
  state,
  reason,
  progress,
  attempts,
}: PiSequenceStep): string {
  const parts: string[] = [];
  if (reason && (state === "running" || state === "failed")) {
    parts.push(reason);
  } else if (state === "running" && progress) {
    const { done, total, current } = progress;
    if (current) parts.push(current);
    parts.push(
      current
        ? `${Math.min(done + 1, total)} of ${total}`
        : `${done} of ${total} done`,
    );
  } else {
    parts.push(STATES[state].word);
  }
  if (attempts > 1 && state !== "waiting") parts.push(`attempt ${attempts}`);
  return parts.join(" · ");
}

type Props = {
  /** The newest one. */
  run: PiSequenceRun;
  /** Shows a spec or a lane in the conversation. */
  onShow: (run: string, step: string) => void;
};

/** The unfinished run, on the upper edge of the prompt box. */
export function PiSequenceBar({ run, onShow }: Props) {
  const [hidden, setHidden] = useState<PiSequenceRun | null>(null);
  const { status, steps } = run;
  const running = status === "running";
  const shown = status !== "stopped" && isUnfinished(run) && hidden !== run;
  const state = running ? "running" : status === "failed" ? status : "stopped";
  const current = steps.filter((step) => step.state === state);

  const listRef = useRef<HTMLUListElement>(null);
  const currentId = current[0]?.id;
  // A long run: the step at work comes into view when it starts.
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = [...(list?.children ?? [])].find(
      (element) => (element as HTMLElement).dataset.step === currentId,
    ) as HTMLElement | undefined;
    if (!shown || !list || !row) return;
    list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
  }, [currentId, shown]);

  return (
    <>
      <p role="status" className="sr-only">
        {announcement(run)}
      </p>
      {shown && (
        <PiPromptPanel
          label="Sequence status"
          summary={sequenceSummary(run)}
          detail={current.map(({ id }) => id).join(", ")}
          listRef={listRef}
          actions={
            <>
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
            </>
          }
        >
          {steps.map((step) => (
            <PiPanelRow
              key={step.id}
              id={step.id}
              state={step.state}
              name={step.id}
              detail={stepDetail(step)}
              onClick={() => onShow(run.id, step.id)}
            >
              {step.state !== "waiting" && (
                <Elapsed
                  startedAt={step.startedAt}
                  endedAt={step.endedAt}
                  running={step.state === "running"}
                />
              )}
            </PiPanelRow>
          ))}
        </PiPromptPanel>
      )}
    </>
  );
}
