import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useContext, useState } from "react";
import {
  type PiActivitySegment,
  type PiActivityStep,
  PiExpandWorkContext,
  summarizeActivity,
} from "./lib/activity";
import { PiOpenFileContext } from "./lib/openFile";
import { PiToolImages, PiToolRow } from "./PiToolRow";

/** Open with "Show all work"; other tools only when they fail. */
const OPEN_TOOLS = new Set(["read", "write", "edit", "bash"]);
const MAX_FILES = 5;

export function PiActivity({ steps, active }: PiActivitySegment) {
  const expanded = useContext(PiExpandWorkContext);
  if (expanded) {
    return steps.map((step) => (
      <Step
        key={step.id}
        step={step}
        open={step.type === "thinking" || OPEN_TOOLS.has(step.name)}
      />
    ));
  }

  const { label, running, failed, changedFiles } = summarizeActivity({
    steps,
    active,
  });
  return (
    <Collapsible className="group/activity flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
      <CollapsibleTrigger className="group flex h-[1.75em] max-w-full min-w-0 items-center gap-1.5 self-start rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          size={12}
          className="shrink-0 group-data-[state=open]:rotate-90"
        />
        {running && (
          <Spinner className="size-3 shrink-0" aria-label="Running" />
        )}
        <span className="truncate" title={label}>
          {label}
        </span>
        {failed > 0 && (
          <span className="shrink-0 text-destructive">{failed} failed</span>
        )}
      </CollapsibleTrigger>
      {/* Only once the work is over, so that the line stays put until then. */}
      {!running && changedFiles.length > 0 && (
        <ChangedFiles paths={changedFiles} />
      )}
      {/* The open rows show their own images. */}
      <div className="empty:hidden group-data-[state=open]/activity:hidden">
        {steps.map(
          (step) =>
            step.type === "tool" && (
              <PiToolImages
                key={step.id}
                name={step.name}
                args={step.args}
                run={step.run}
              />
            ),
        )}
      </div>
      <CollapsibleContent className="ml-1.5 flex flex-col gap-2 border-l border-border/60 pl-3 text-foreground">
        {steps.map((step) => (
          <Step key={step.id} step={step} open={steps.length === 1} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ChangedFiles({ paths }: { paths: string[] }) {
  const openFile = useContext(PiOpenFileContext);
  return (
    <ul
      aria-label="Changed files"
      className="ml-[18px] flex min-w-0 flex-wrap gap-x-3 gap-y-1"
    >
      {paths.slice(0, MAX_FILES).map((path) => (
        <li key={path} className="flex min-w-0">
          <button
            type="button"
            title={path}
            className="truncate rounded outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={() => openFile(path)}
          >
            {path.split(/[\\/]/).pop() || path}
          </button>
        </li>
      ))}
      {paths.length > MAX_FILES && <li>+{paths.length - MAX_FILES} more</li>}
    </ul>
  );
}

function Step({ step, open }: { step: PiActivityStep; open: boolean }) {
  return step.type === "thinking" ? (
    <ThinkingRow text={step.text} open={open} />
  ) : (
    <PiToolRow
      name={step.name}
      args={step.args}
      run={step.run}
      pending={step.pending}
      open={open}
    />
  );
}

const ThinkingRow = memo(function ThinkingRow({
  text,
  open,
}: {
  text: string;
  open: boolean;
}) {
  const [toggled, setToggled] = useState<boolean | null>(null);
  return (
    <Collapsible open={toggled ?? open} onOpenChange={setToggled}>
      <CollapsibleTrigger className="group flex items-center gap-1.5 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          size={12}
          className="group-data-[state=open]:rotate-90"
        />
        Thinking
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1 ml-1.5 max-w-[42em] border-l border-border/60 pl-3 text-xs leading-[1.6] whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
        {text}
      </CollapsibleContent>
    </Collapsible>
  );
});
