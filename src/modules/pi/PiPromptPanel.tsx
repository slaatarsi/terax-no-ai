import { cn } from "@/lib/utils";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, type Ref, useId, useState } from "react";
import type { PiSequenceStepState } from "./lib/sequence";
import { StateIcon } from "./PiSequenceCard";

/** Holds the panels on the upper edge of the prompt box, without any too. */
export function PiPromptPanels({ children }: { children: ReactNode }) {
  return (
    <div className="mx-3 overflow-hidden rounded-t-[10px] border-pi-border-strong bg-pi-inset text-xs has-[section]:border has-[section]:border-b-0">
      {children}
    </div>
  );
}

export function PiPromptPanel({
  label,
  summary,
  detail,
  actions,
  listRef,
  children,
}: {
  label: string;
  summary: string;
  /** Beside the summary while the list is closed. */
  detail: string;
  actions?: ReactNode;
  listRef?: Ref<HTMLUListElement>;
  /** The rows. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const listId = useId();
  return (
    <section
      aria-label={label}
      className="border-pi-border-strong [section~&]:border-t"
    >
      <div className="relative flex min-h-8 flex-wrap items-center gap-x-2 px-3 text-pi-secondary hover:text-foreground @min-[480px]:flex-nowrap">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          title={summary}
          // The whole line opens and closes the list, except the actions.
          className="min-w-0 flex-1 basis-0 truncate py-1.5 text-left font-medium @min-[480px]:flex-initial @min-[480px]:basis-auto outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
          onClick={() => setOpen(!open)}
        >
          {summary}
        </button>
        <span className="ml-1 hidden min-w-0 flex-1 truncate text-pi-muted @min-[480px]:inline">
          {!open && (
            <span className="hidden @min-[640px]:inline">{detail}</span>
          )}
        </span>
        {actions && (
          // On a line of their own in a narrow pane.
          <div className="relative z-10 order-last flex shrink-0 basis-full items-center gap-1.5 pb-1.5 @min-[480px]:order-none @min-[480px]:basis-auto @min-[480px]:pb-0">
            {actions}
          </div>
        )}
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={14}
          className={cn("shrink-0 text-pi-muted", !open && "rotate-180")}
        />
      </div>
      <ul
        ref={listRef}
        id={listId}
        hidden={!open}
        className="relative max-h-[min(12rem,25vh)] overflow-y-auto px-3 pb-2"
      >
        {children}
      </ul>
    </section>
  );
}

/** One line: what it is, what it does now, and figures at the end. */
export function PiPanelRow({
  id,
  state,
  name,
  detail,
  detailClassName,
  depth = 0,
  onClick,
  children,
}: {
  /** To find the row in its list. */
  id?: string;
  state: PiSequenceStepState;
  name: string;
  detail: string;
  detailClassName?: string | false;
  depth?: number;
  /** Shows more about it in the conversation. */
  onClick?: () => void;
  /** The figures. */
  children: ReactNode;
}) {
  const running = state === "running";
  const nameClassName = cn(
    "max-w-2/5 shrink-0 truncate",
    running ? "font-medium text-foreground" : "text-pi-secondary",
  );
  return (
    <li
      data-step={id}
      className={cn(
        "relative flex min-w-0 items-center gap-2 py-1",
        (state === "done" || state === "stopped" || state === "skipped") &&
          "opacity-70",
        onClick && "hover:opacity-100",
      )}
      style={{ paddingLeft: `${depth * 1.25}rem` }}
    >
      <span className={cn("shrink-0", running && "text-primary")}>
        <StateIcon state={state} />
      </span>
      {onClick ? (
        <button
          type="button"
          title={`Show ${name} in the conversation`}
          className={cn(
            nameClassName,
            "rounded text-left outline-none after:absolute after:inset-0 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
          )}
          onClick={onClick}
        >
          {name}
        </button>
      ) : (
        <span className={nameClassName} title={name}>
          {name}
        </span>
      )}
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-pi-muted",
          state === "failed" && "text-destructive",
          detailClassName,
        )}
        title={detail}
      >
        {detail}
      </span>
      {children}
    </li>
  );
}
