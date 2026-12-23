import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { Alert02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useContext, useState } from "react";
import { PiOpenFileContext } from "./lib/openFile";
import { runCommand, type SequencePreview } from "./lib/sequencePreview";
import { PiSequenceControlContext } from "./PiSequenceActions";
import { CARD, Chevron, FOCUS, Link } from "./PiSequenceCard";

const WRAP = "min-w-0 [overflow-wrap:anywhere]";

const counted = (count: number, unit: string) =>
  `${count} ${unit}${count === 1 ? "" : "s"}`;

type Props = { command: string; preview: SequencePreview };

export function PiSequencePreview({ command, preview }: Props) {
  const control = useContext(PiSequenceControlContext);
  const { kind, lanes, specs, base, maxParallel, warnings, errors, other } =
    preview;
  const total =
    kind === "lanes"
      ? counted(lanes.length, "lane")
      : counted(specs.length, "spec");
  const summary = [total];
  if (kind === "lanes") {
    const laneSpecs = lanes.reduce((sum, lane) => sum + lane.specs.length, 0);
    summary.push(counted(laneSpecs, "spec"));
    if (lanes.length > 1) summary.push(`${maxParallel} at a time`);
  }
  return (
    <section aria-label="Sequence preview" className={CARD}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-muted-foreground">
        <p className={cn(WRAP, "mr-auto font-medium text-foreground")}>
          Sequence preview /{preview.template}
        </p>
        <p>{summary.join(", ")}</p>
      </div>
      <p className={cn(WRAP, "text-muted-foreground")}>
        Nothing has run yet.{" "}
        {kind === "lanes"
          ? `Each lane gets its own worktree, branch and pull request${base && ` from ${base}`}.`
          : "Each spec runs in a fresh session, in this order."}
      </p>
      <ol className="flex min-w-0 flex-col gap-1.5">
        {lanes.map(({ branch, issues, specs }, index) => (
          <Numbered key={branch} number={index + 1}>
            <div className="flex flex-wrap items-baseline gap-x-4">
              <p className={cn(WRAP, "mr-auto font-medium")}>{branch}</p>
              {issues.length > 0 && (
                <p className={cn(WRAP, "text-muted-foreground")}>
                  {issues.join(" ")}
                </p>
              )}
            </div>
            <ol className="mt-0.5 ml-3 flex flex-col gap-0.5">
              {specs.map((path) => (
                <li key={path} className="flex">
                  <SpecLink path={path} />
                </li>
              ))}
            </ol>
          </Numbered>
        ))}
        {specs.map((path, index) => (
          <Numbered key={path} number={index + 1}>
            <SpecLink path={path} />
          </Numbered>
        ))}
      </ol>
      {warnings.length > 0 && (
        <ul className="flex min-w-0 flex-col gap-1.5">
          {warnings.map((warning) => (
            <Warning
              key={`${warning.text}: ${warning.details}`}
              warning={warning}
            />
          ))}
        </ul>
      )}
      {errors.length > 0 && (
        <div className={cn(WRAP, "text-destructive")}>
          <p className="font-medium">This would not start</p>
          <p className="whitespace-pre-wrap">{errors.join("\n")}</p>
        </div>
      )}
      {other.length > 0 && (
        <p className={cn(WRAP, "whitespace-pre-wrap text-muted-foreground")}>
          {other.join("\n")}
        </p>
      )}
      {control && errors.length === 0 && (
        <Button
          size="xs"
          variant="secondary"
          className="self-start"
          disabled={
            control.busy || control.exited || control.run?.status === "running"
          }
          onClick={(event) => {
            // A double click must not start the sequence twice.
            if (event.detail < 2) control.execute(runCommand(command));
          }}
        >
          Run {total}
        </Button>
      )}
    </section>
  );
}

function Numbered({
  number,
  children,
}: {
  number: number;
  children: ReactNode;
}) {
  return (
    <li className="flex min-w-0 gap-2">
      <span className="min-w-4 shrink-0 text-right text-muted-foreground tabular-nums">
        {number}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

function SpecLink({ path }: { path: string }) {
  const openFile = useContext(PiOpenFileContext);
  return (
    <Link
      title={path}
      className={cn(WRAP, "shrink text-left")}
      onClick={() => openFile(path)}
    >
      {path.replace(/^.*[\\/]/, "").replace(/\.md$/i, "")}
    </Link>
  );
}

function Warning({
  warning: { text, details },
}: {
  warning: SequencePreview["warnings"][number];
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="flex min-w-0 gap-2">
      <HugeiconsIcon
        icon={Alert02Icon}
        size={12}
        aria-hidden
        className="mt-0.5 w-4 shrink-0 text-amber-600 dark:text-amber-400"
      />
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        className="min-w-0 flex-1"
      >
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
          <p className={WRAP}>
            <span className="sr-only">Warning: </span>
            {text}
          </p>
          {details && (
            <CollapsibleTrigger
              className={cn(
                FOCUS,
                "flex items-center gap-1.5 text-muted-foreground hover:text-foreground",
              )}
            >
              <Chevron open={open} />
              {open ? "Hide" : "Show"} details
            </CollapsibleTrigger>
          )}
        </div>
        <CollapsibleContent className={cn(WRAP, "mt-1 text-muted-foreground")}>
          {details}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
