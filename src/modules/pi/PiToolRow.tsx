import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  ArrowRight01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  CircleDashedIcon,
  MinusSignCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useContext, useMemo, useState } from "react";
import type { PiToolRun } from "./lib/conversation";
import { PiOpenFileContext } from "./lib/openFile";
import {
  diffLineKind,
  formatDuration,
  type PiDiffLineKind,
  type PiToolSection,
  resultImages,
  toolDetails,
  toolOperation,
  toolPath,
  toolTexts,
} from "./lib/toolDetails";
import { type PiToolState, summarizeToolArgs, toolState } from "./lib/view";
import { PiCopyButton } from "./PiCopyButton";
import { PiImageButton } from "./PiImageButton";

const STATES = {
  pending: {
    label: "Pending",
    icon: CircleDashedIcon,
    className: "text-pi-muted",
  },
  running: { label: "Running", icon: null, className: "text-primary" },
  done: {
    label: "Done",
    icon: CheckmarkCircle02Icon,
    className: "text-success",
  },
  failed: {
    label: "Failed",
    icon: CancelCircleIcon,
    className: "text-destructive",
  },
  "no-result": {
    label: "No result",
    icon: MinusSignCircleIcon,
    className: "text-pi-muted",
  },
} satisfies Record<PiToolState, unknown>;

export function PiToolStateIcon({ state }: { state: PiToolState }) {
  const { label, icon, className } = STATES[state];
  return icon ? (
    <HugeiconsIcon
      icon={icon}
      size={14}
      role="img"
      aria-label={label}
      className={cn("shrink-0", className)}
    />
  ) : (
    <Spinner
      role="img"
      aria-label={label}
      className={cn("size-3.5 shrink-0", className)}
    />
  );
}

/** The work stands back behind the reply, until it is pointed at. */
export const WORK_STYLE =
  "opacity-70 hover:opacity-100 has-[:focus-visible]:opacity-100";

type Props = {
  name: string;
  args: unknown;
  run: PiToolRun | undefined;
  pending: boolean;
  /** Until the user toggles it. A failed call is always open at first. */
  open: boolean;
};

export const PiToolRow = memo(function PiToolRow({
  name,
  args,
  run,
  pending,
  open,
}: Props) {
  const openFile = useContext(PiOpenFileContext);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const state = toolState(run, pending);
  const path = toolPath(name, args);
  const summary = summarizeToolArgs(args);
  const { label, className } = STATES[state];
  const durationMs = run?.durationMs ?? null;
  const workStyle = state !== "failed" && WORK_STYLE;
  return (
    <Collapsible
      open={toggled ?? (open || state === "failed")}
      onOpenChange={setToggled}
      className="min-w-0 font-mono text-xs"
    >
      <div className={cn("flex min-w-0 items-center gap-2", workStyle)}>
        <CollapsibleTrigger
          className={cn(
            "group flex items-center gap-2 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            // A long path gives way before the operation does.
            path === null ? "min-w-0" : "shrink-0",
          )}
        >
          <HugeiconsIcon
            icon={ArrowRight01Icon}
            size={12}
            className="shrink-0 text-pi-muted group-data-[state=open]:rotate-90"
          />
          <PiToolStateIcon state={state} />
          <span className="truncate" title={name}>
            {toolOperation(name)}
          </span>
          {path === null && (
            // Takes what the name of the tool leaves.
            <span className="flex-1 truncate text-pi-muted" title={summary}>
              {summary}
            </span>
          )}
        </CollapsibleTrigger>
        {path !== null && (
          <button
            type="button"
            title={`Open ${path}`}
            className="min-w-0 truncate rounded text-pi-muted outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={() => openFile(path)}
          >
            {path}
          </button>
        )}
        <span className="ml-auto flex shrink-0 gap-2 empty:hidden">
          {(state === "failed" || state === "no-result") && (
            // The icon already says it to a screen reader.
            <span aria-hidden className={className}>
              {label}
            </span>
          )}
          {durationMs !== null && (
            <span className="text-pi-muted tabular-nums">
              {formatDuration(durationMs)}
            </span>
          )}
        </span>
      </div>
      <CollapsibleContent
        className={cn(
          "mt-1 ml-1.5 flex flex-col gap-2 border-l border-border/60 pl-3 animate-in fade-in duration-(--dur-fast)",
          workStyle,
        )}
      >
        <ToolDetails name={name} args={args} run={run} state={state} />
      </CollapsibleContent>
      <PiToolImages name={name} args={args} run={run} />
    </Collapsible>
  );
});

/** The images a tool returned, such as an image file that Pi read. */
export const PiToolImages = memo(function PiToolImages({
  name,
  args,
  run,
}: Pick<Props, "name" | "args" | "run">) {
  return resultImages(run?.result ?? run?.partialResult).map(
    ({ data, mimeType }, index) => (
      <PiImageButton
        // biome-ignore lint/suspicious/noArrayIndexKey: result images have no ID and keep their order.
        key={index}
        src={`data:${mimeType};base64,${data}`}
        alt={toolPath(name, args) ?? `Result of ${name}`}
        className="mt-1.5 ml-[22px] max-w-[min(32rem,calc(100%-22px))] border-border/60"
        imageClassName="max-h-80 max-w-full"
      />
    ),
  );
});

function ToolDetails({
  name,
  args,
  run,
  state,
}: Pick<Props, "name" | "args" | "run"> & { state: PiToolState }) {
  const { input, output } = useMemo(
    () => toolDetails(name, args, run),
    [name, args, run],
  );
  return (
    <>
      {input && (
        <Section
          section={input}
          fullText={() => toolTexts(name, args, run).input}
        />
      )}
      {output && (
        <Section
          section={output}
          fullText={() => toolTexts(name, args, run).output}
          fromEnd={name === "bash"}
        />
      )}
      {!output &&
        (state === "done" || state === "failed") &&
        resultImages(run?.result).length === 0 && (
          <p className="text-pi-muted">No output</p>
        )}
      {state === "no-result" && (
        <p className="text-pi-muted">Pi reported no result for this call.</p>
      )}
    </>
  );
}

const DIFF_CLASS: Record<PiDiffLineKind, string> = {
  added: "bg-success/10 text-success",
  removed: "bg-destructive/10 text-destructive",
  context: "text-pi-muted",
};

function Section({
  section: { label, text, note },
  fullText,
  fromEnd = false,
}: {
  section: PiToolSection;
  /** The text without the cut. */
  fullText: () => string;
  fromEnd?: boolean;
}) {
  return (
    <section aria-label={label} className="group/copy">
      <div className="flex items-center justify-between text-pi-muted">
        {label}
        <PiCopyButton text={fullText} label={`Copy ${label.toLowerCase()}`} />
      </div>
      <div
        className={cn(
          "flex max-h-96 overflow-auto rounded-md bg-pi-inset px-2 py-1.5",
          // A reversed column starts at its end and stays there as it grows.
          fromEnd ? "flex-col-reverse" : "flex-col",
        )}
      >
        <pre className="leading-[1.5] whitespace-pre-wrap [overflow-wrap:anywhere]">
          {label === "Changes"
            ? text.split("\n").map((line, index) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: diff lines have no ID and can repeat.
                  key={index}
                  className={cn("block", DIFF_CLASS[diffLineKind(line)])}
                >
                  {line || " "}
                </span>
              ))
            : text}
        </pre>
      </div>
      {note && <p className="mt-1 text-pi-muted">{note}</p>}
    </section>
  );
}
