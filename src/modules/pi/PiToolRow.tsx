import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  ArrowRight01Icon,
  Cancel01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useContext, useMemo, useState } from "react";
import type { PiToolRun } from "./lib/conversation";
import { PiOpenFileContext } from "./lib/openFile";
import {
  diffLineKind,
  type PiDiffLineKind,
  type PiToolSection,
  resultImages,
  toolDetails,
  toolPath,
} from "./lib/toolDetails";
import { type PiToolState, summarizeToolArgs, toolState } from "./lib/view";

const TOOL_LABEL: Record<PiToolState, string> = {
  running: "Running",
  done: "Done",
  failed: "Failed",
};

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
  return (
    <Collapsible
      open={toggled ?? (open || state === "failed")}
      onOpenChange={setToggled}
      className="min-w-0 font-mono text-xs"
    >
      <div className="flex min-w-0 items-center gap-2">
        <CollapsibleTrigger className="group flex min-w-0 items-center gap-2 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <HugeiconsIcon
            icon={ArrowRight01Icon}
            size={12}
            className="shrink-0 text-muted-foreground group-data-[state=open]:rotate-90"
          />
          {state === "running" ? (
            <Spinner
              className="size-3 shrink-0"
              aria-label={TOOL_LABEL.running}
            />
          ) : (
            <HugeiconsIcon
              icon={state === "done" ? Tick02Icon : Cancel01Icon}
              size={12}
              role="img"
              aria-label={TOOL_LABEL[state]}
              className={cn(
                "shrink-0",
                state === "done" ? "text-muted-foreground" : "text-destructive",
              )}
            />
          )}
          <span className="shrink-0">{name}</span>
          {path === null && (
            <span className="truncate text-muted-foreground" title={summary}>
              {summary}
            </span>
          )}
        </CollapsibleTrigger>
        {path !== null && (
          <button
            type="button"
            title={`Open ${path}`}
            className="min-w-0 truncate rounded text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={() => openFile(path)}
          >
            {path}
          </button>
        )}
      </div>
      <CollapsibleContent className="mt-1 ml-1.5 flex flex-col gap-2 border-l border-border/60 pl-3">
        <ToolDetails
          name={name}
          args={args}
          run={run}
          running={state === "running"}
        />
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
      <img
        // biome-ignore lint/suspicious/noArrayIndexKey: result images have no ID and keep their order.
        key={index}
        src={`data:${mimeType};base64,${data}`}
        alt={toolPath(name, args) ?? `Result of ${name}`}
        decoding="async"
        className="mt-1.5 ml-[18px] block max-h-80 max-w-[min(32rem,calc(100%-18px))] rounded border border-border/60"
      />
    ),
  );
});

function ToolDetails({
  name,
  args,
  run,
  running,
}: Pick<Props, "name" | "args" | "run"> & { running: boolean }) {
  const { input, output } = useMemo(
    () => toolDetails(name, args, run),
    [name, args, run],
  );
  return (
    <>
      {input && <Section section={input} />}
      {output ? (
        <Section section={output} fromEnd={name === "bash"} />
      ) : (
        !running &&
        resultImages(run?.result).length === 0 && (
          <p className="text-muted-foreground">No output</p>
        )
      )}
    </>
  );
}

const DIFF_CLASS: Record<PiDiffLineKind, string> = {
  added: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  removed: "bg-destructive/10 text-destructive",
  context: "text-muted-foreground",
};

function Section({
  section: { label, text, note },
  fromEnd = false,
}: {
  section: PiToolSection;
  fromEnd?: boolean;
}) {
  return (
    <section aria-label={label}>
      <div
        className={cn(
          "flex max-h-96 overflow-auto rounded bg-foreground/[0.04] px-2 py-1.5",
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
      {note && <p className="mt-1 text-muted-foreground">{note}</p>}
    </section>
  );
}
