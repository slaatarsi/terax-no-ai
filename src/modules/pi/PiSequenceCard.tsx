import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { openExternalUrl } from "@/lib/external-link";
import { cn } from "@/lib/utils";
import {
  ArrowRight01Icon,
  Cancel01Icon,
  CircleIcon,
  MinusSignIcon,
  StopIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { PiOpenFileContext } from "./lib/openFile";
import {
  formatElapsed,
  type PiSequenceRun,
  type PiSequenceStep,
  type PiSequenceStepState,
  sequenceSummary,
} from "./lib/sequence";
import { PiSequenceActions } from "./PiSequenceActions";

/** The jump to the latest prompt of a step, or null if there is none. */
export const PiStepJumpContext = createContext<
  (run: string, id: string) => (() => void) | null
>(() => null);

/** A longer run hides its finished steps, except the last ones. */
const MAX_STEPS = 10;
const SHOWN_DONE = 2;
const TICK_MS = 15_000;

export const FOCUS =
  "rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

export const CARD =
  "flex min-w-0 flex-col gap-2 rounded-md border border-border/60 px-3 py-2.5 text-xs";

const STATES: Record<
  PiSequenceStepState,
  { word: string; bar: string; color: string; icon: typeof Tick02Icon | null }
> = {
  waiting: {
    word: "Waiting",
    bar: "bg-muted",
    color: "text-muted-foreground",
    icon: CircleIcon,
  },
  running: {
    word: "Running",
    bar: "bg-primary",
    color: "text-foreground",
    icon: null,
  },
  done: {
    word: "Done",
    bar: "bg-emerald-600 dark:bg-emerald-400",
    color: "text-emerald-600 dark:text-emerald-400",
    icon: Tick02Icon,
  },
  failed: {
    word: "Failed",
    bar: "bg-destructive",
    color: "text-destructive",
    icon: Cancel01Icon,
  },
  stopped: {
    word: "Stopped",
    bar: "bg-amber-600 dark:bg-amber-400",
    color: "text-amber-600 dark:text-amber-400",
    icon: StopIcon,
  },
  skipped: {
    word: "Skipped",
    bar: "bg-muted",
    color: "text-muted-foreground",
    icon: MinusSignIcon,
  },
};

export function PiSequenceCard({ run }: { run: PiSequenceRun }) {
  const [showAll, setShowAll] = useState(false);
  const { steps, error } = run;
  const summary = sequenceSummary(run);
  const finished =
    steps.length > MAX_STEPS
      ? steps.filter(({ state }) => state === "done").slice(0, -SHOWN_DONE)
      : [];
  const shown = showAll
    ? steps
    : steps.filter((step) => !finished.includes(step));
  const unit = run.kind === "lanes" ? "lane" : "spec";
  // The extension writes "<id>: <reason>", and the helper cuts long texts.
  const errorShown = steps.some(
    ({ id, state, reason }) =>
      state === "failed" && error && `${id}: ${reason}`.startsWith(error),
  );
  return (
    <section aria-label="Sequence" data-sequence className={CARD}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-muted-foreground">
        <p className="mr-auto min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">
          Sequence /{run.template}
        </p>
        <p>{summary}</p>
        <Elapsed
          startedAt={run.startedAt}
          endedAt={run.endedAt}
          running={run.status === "running"}
        />
      </div>
      <div role="img" aria-label={summary} className="flex gap-0.5">
        {steps.map(({ id, state }) => (
          <div
            key={id}
            className={cn("h-1.5 min-w-0 flex-1 rounded-sm", STATES[state].bar)}
          />
        ))}
      </div>
      {finished.length > 0 && (
        <button
          type="button"
          aria-expanded={showAll}
          className={cn(
            FOCUS,
            "flex items-center gap-1.5 self-start text-muted-foreground hover:text-foreground",
          )}
          onClick={() => setShowAll(!showAll)}
        >
          <Chevron open={showAll} />
          {showAll ? "Hide" : "Show"} {finished.length} finished {unit}
          {finished.length > 1 && "s"}
        </button>
      )}
      <ol className="flex min-w-0 flex-col gap-1.5">
        {shown.map((step) => (
          <Step key={step.id} runId={run.id} step={step} />
        ))}
      </ol>
      {error && !errorShown && (
        <p className="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
      <PiSequenceActions run={run} />
    </section>
  );
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <HugeiconsIcon
      icon={ArrowRight01Icon}
      size={12}
      className={cn("shrink-0", open && "rotate-90")}
    />
  );
}

function Step({ runId, step }: { runId: string; step: PiSequenceStep }) {
  const [toggled, setToggled] = useState<boolean | null>(null);
  const { state, reason, prUrl } = step;
  const failed = state === "failed";
  const open = toggled ?? failed;
  const expandable =
    failed ||
    (state !== "running" &&
      state !== "waiting" &&
      !!(reason || step.summary || step.check));
  const line = "flex min-w-0 flex-1 items-center gap-1.5 text-left";
  return (
    <li>
      <Collapsible open={expandable && open} onOpenChange={setToggled}>
        <div className="flex min-w-0 items-center gap-2">
          {expandable ? (
            <CollapsibleTrigger className={cn(FOCUS, line)}>
              <Chevron open={open} />
              <StepLine step={step} />
            </CollapsibleTrigger>
          ) : (
            <div className={line}>
              <span className="w-3 shrink-0" />
              <StepLine step={step} />
            </div>
          )}
          {state === "done" && prUrl && <PullRequest url={prUrl} />}
        </div>
        {state === "running" && <RunningDetail step={step} />}
        <CollapsibleContent className="mt-1 ml-9 flex flex-col gap-1.5">
          <StepDetails runId={runId} step={step} />
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

export function StateIcon({ state }: { state: PiSequenceStepState }) {
  const { icon, color } = STATES[state];
  return icon ? (
    <HugeiconsIcon
      icon={icon}
      size={12}
      aria-hidden
      className={cn("shrink-0", color)}
    />
  ) : (
    <Spinner className="size-3 shrink-0" aria-hidden />
  );
}

function StepLine({ step }: { step: PiSequenceStep }) {
  const { id, path, state, attempts } = step;
  const { word, color } = STATES[state];
  const wordVisible =
    state === "failed" || state === "stopped" || state === "skipped";
  return (
    <>
      <StateIcon state={state} />
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          state === "waiting" && "text-muted-foreground",
        )}
        title={path ?? id}
      >
        {id}
      </span>
      {attempts > 1 && state !== "waiting" && (
        <span className="shrink-0 text-muted-foreground">
          Attempt {attempts}
        </span>
      )}
      <span className={wordVisible ? cn("shrink-0", color) : "sr-only"}>
        {word}
      </span>
      {state !== "waiting" && (
        <Elapsed
          startedAt={step.startedAt}
          endedAt={step.endedAt}
          running={state === "running"}
        />
      )}
    </>
  );
}

function RunningDetail({ step }: { step: PiSequenceStep }) {
  const { reason, progress } = step;
  const className = "mt-0.5 ml-9 text-muted-foreground";
  if (reason) {
    return (
      <p
        className={cn(
          className,
          "whitespace-pre-wrap [overflow-wrap:anywhere]",
        )}
      >
        {reason}
      </p>
    );
  }
  if (!progress) return null;
  const { done, total, current } = progress;
  return (
    <p className={cn(className, "flex min-w-0 gap-2")}>
      {current && (
        <span className="truncate" title={current}>
          {current}
        </span>
      )}
      <span className="shrink-0">
        {current
          ? `${Math.min(done + 1, total)} of ${total}`
          : `${done} of ${total} done`}
      </span>
    </p>
  );
}

function StepDetails({
  runId,
  step: { id, path, state, reason, summary, check, prUrl, log },
}: {
  runId: string;
  step: PiSequenceStep;
}) {
  const openFile = useContext(PiOpenFileContext);
  const jump = useContext(PiStepJumpContext)(runId, id);
  const text = "whitespace-pre-wrap [overflow-wrap:anywhere]";
  return (
    <>
      {reason && <p className={text}>{reason}</p>}
      {summary && (
        <p className={cn(text, "text-muted-foreground")}>{summary}</p>
      )}
      {check && (
        <div className="flex flex-col gap-1">
          <p className={text}>
            Failed check: <code>{check.command}</code>
          </p>
          {check.output && (
            <pre
              // biome-ignore lint/a11y/noNoninteractiveTabindex: the focus lets the keyboard scroll it.
              tabIndex={0}
              className={cn(
                FOCUS,
                text,
                "max-h-48 overflow-auto bg-foreground/[0.04] px-2 py-1.5",
              )}
            >
              {check.output}
            </pre>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 empty:hidden">
        {jump && <Link onClick={jump}>Show output</Link>}
        {path && <Link onClick={() => openFile(path)}>Open spec</Link>}
        {state !== "done" && prUrl && <PullRequest url={prUrl} />}
        {state === "failed" && log && (
          <Link onClick={() => openFile(log)}>Open log</Link>
        )}
      </div>
    </>
  );
}

function PullRequest({ url }: { url: string }) {
  return <Link onClick={() => openExternalUrl(url)}>Pull request</Link>;
}

export function Link({
  onClick,
  title,
  className,
  children,
}: {
  onClick: () => void;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      className={cn(
        FOCUS,
        "shrink-0 text-muted-foreground underline underline-offset-2 hover:text-foreground",
        className,
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Elapsed({
  startedAt,
  endedAt,
  running,
}: {
  startedAt: number | null;
  endedAt: number | null;
  running: boolean;
}) {
  if (startedAt === null || (!running && endedAt === null)) return null;
  return (
    <span className="shrink-0 text-muted-foreground tabular-nums">
      {running || endedAt === null ? (
        <RunningTime startedAt={startedAt} />
      ) : (
        formatElapsed(endedAt - startedAt)
      )}
    </span>
  );
}

function RunningTime({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return formatElapsed(now - startedAt);
}
