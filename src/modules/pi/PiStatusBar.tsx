import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useEffect, useState } from "react";
import type { PiConversation } from "./lib/conversation";
import {
  contextFigures,
  highQuotas,
  LEVEL_WORDS,
  type PiSessionState,
  type PiUsageLevel,
  type PiUsagePart,
  sessionState,
  statusParts,
  usageParts,
} from "./lib/view";

const LEVEL_COLORS: Record<PiUsageLevel, string> = {
  ok: "text-success",
  warning: "text-warning",
  critical: "text-destructive",
};

const STATE_COLORS: Record<PiSessionState, string> = {
  Starting: "bg-muted-foreground",
  Ready: "bg-success",
  Working: "bg-primary",
  "Needs an answer": "bg-warning",
  Exited: "bg-destructive",
};

type Props = {
  conversation: PiConversation;
  profile: string | null;
  /** Pi did not start; the conversation keeps its status then. */
  failed: boolean;
  /** Pi works, also on a compaction or a retry. */
  busy: boolean;
  visible: boolean;
  mcpMenu: ReactNode;
};

export function PiStatusBar({
  conversation,
  profile,
  failed,
  busy,
  visible,
  mcpMenu,
}: Props) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);

  const { stats, statusTexts } = conversation;
  const state = sessionState(conversation, failed, busy);
  const account = statusTexts.account?.trim().replace(/^acct:\s*/, "");
  const who = [profile, account].filter(Boolean).join(" · ") || "pi";
  const context = stats && contextFigures(stats);
  const texts = Object.entries(statusTexts).filter(
    ([key, text]) => key !== "mcp" && text.trim(),
  );
  const usage = stats ? usageParts(stats) : [];

  return (
    // Smaller than the conversation, at any font size setting. The shrink
    // factors make the account give way first, then the state, the MCP menu, the quota;
    // smaller steps would take a fraction of a pixel, enough for an ellipsis.
    <footer className="flex h-8 shrink-0 items-center gap-x-2 px-4 @md:gap-x-3 text-[length:max(11px,calc(var(--text-xs)-2px))] whitespace-nowrap text-muted-foreground">
      <span className="flex min-w-1.5 shrink-[1e10] items-center gap-1.5">
        <span
          className={cn("size-1.5 shrink-0 rounded-full", STATE_COLORS[state])}
        />
        <span title={state} className="truncate">
          {state}
        </span>
      </span>
      <span title={who} className="min-w-0 shrink-[1e15] truncate">
        {who}
      </span>
      {context && (
        <span
          role="img"
          aria-label={context.label}
          title={context.label}
          className={cn(
            "flex shrink-0 items-center gap-1 tabular-nums",
            context.level && LEVEL_COLORS[context.level],
          )}
        >
          <ContextRing percent={context.percent} />
          {context.percent === null ? "?" : `${Math.floor(context.percent)}%`}
        </span>
      )}
      {mcpMenu}
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {texts.map(([key, text]) => {
          const high = highQuotas(key, text);
          return (
            high && (
              <span key={key} title={text} className="truncate">
                <StatusText name={key} text={high} />
              </span>
            )
          );
        })}
        {(context || usage.length > 0 || texts.length > 0) && (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Session details"
                title="Session details"
                className="rounded-md"
              >
                <HugeiconsIcon icon={InformationCircleIcon} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="end"
              collisionPadding={8}
              aria-label="Session details"
              className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1rem)] overflow-y-auto text-xs"
            >
              <PiSessionDetails
                context={context?.parts ?? []}
                usage={usage}
                texts={texts}
              />
            </PopoverContent>
          </Popover>
        )}
      </div>
    </footer>
  );
}

function ContextRing({ percent }: { percent: number | null }) {
  const circle = { cx: 8, cy: 8, r: 6, fill: "none", strokeWidth: 2.5 };
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="size-3.5 -rotate-90"
      stroke="currentColor"
    >
      <circle {...circle} className="opacity-25" />
      {percent !== null && percent > 0 && (
        <circle
          {...circle}
          pathLength={100}
          strokeDasharray={`${Math.min(percent, 100)} 100`}
        />
      )}
    </svg>
  );
}

function StatusText({ name, text }: { name: string; text: string }) {
  return statusParts(name, text).map((part, index) => (
    <span
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no identity of their own
      key={index}
      className={cn("tabular-nums", part.level && LEVEL_COLORS[part.level])}
    >
      {part.text}
      {part.level && part.level !== "ok" && (
        <span className="sr-only"> ({LEVEL_WORDS[part.level]})</span>
      )}
    </span>
  ));
}

export function PiSessionDetails({
  context,
  usage,
  texts,
}: {
  context: PiUsagePart[];
  usage: PiUsagePart[];
  /** The key and the text of each extension. */
  texts: [string, string][];
}) {
  const figures = (parts: PiUsagePart[]) =>
    parts.map(({ label, text }): [string, ReactNode] => [label, text]);
  return (
    <>
      <Section title="Context" rows={figures(context)} />
      <Section title="Usage" rows={figures(usage)} />
      <Section
        title="Extensions"
        rows={texts.map(([key, text]) => [
          key,
          <StatusText key={key} name={key} text={text} />,
        ])}
      />
    </>
  );
}

function Section({
  title,
  rows,
}: {
  title: string;
  rows: [string, ReactNode][];
}) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3 className="mb-1.5 font-medium">{title}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right whitespace-pre-wrap tabular-nums select-text [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
