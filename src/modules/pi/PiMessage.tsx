import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { MarkdownLink } from "@/modules/markdown/MarkdownLink";
import { MarkdownCode } from "@/modules/markdown/markdown-code";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo } from "react";
import { Streamdown } from "streamdown";
import type {
  PiAssistantItem,
  PiCommandItem,
  PiNoticeItem,
} from "./lib/conversation";
import { type PiPromptBlock, samePromptBlock } from "./lib/view";
import { PiToolRow } from "./PiToolRow";

const components = { a: MarkdownLink, code: MarkdownCode };

const TextPart = memo(function TextPart({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  return (
    <Streamdown
      className="text-sm [&_pre]:text-xs [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
      components={components}
      mode={streaming ? "streaming" : "static"}
      parseIncompleteMarkdown={streaming}
    >
      {text}
    </Streamdown>
  );
});

const ThinkingPart = memo(function ThinkingPart({ text }: { text: string }) {
  return (
    <Collapsible defaultOpen>
      <CollapsibleTrigger className="group flex items-center gap-1.5 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          size={12}
          className="group-data-[state=open]:rotate-90"
        />
        Thinking
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1 ml-1.5 border-l border-border/60 pl-3 text-xs whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
        {text}
      </CollapsibleContent>
    </Collapsible>
  );
});

function AssistantMessage({
  item,
  runs,
  live,
}: {
  item: PiAssistantItem;
  runs: PiPromptBlock["runs"];
  live: boolean;
}) {
  const pending = live && (item.streaming || item.stopReason === "toolUse");
  return (
    <>
      {item.blocks.map((part, index) => {
        if (part.type === "toolCall") {
          return (
            <PiToolRow
              key={part.id}
              name={part.name}
              args={part.args}
              run={runs[part.id]}
              pending={pending}
            />
          );
        }
        if (!part.text.trim()) return null;
        // Pi only ever appends blocks, so the position identifies them.
        const key = `${part.type}-${index}`;
        return part.type === "text" ? (
          <TextPart
            key={key}
            text={part.text}
            streaming={item.streaming && index === item.blocks.length - 1}
          />
        ) : (
          <ThinkingPart key={key} text={part.text} />
        );
      })}
      {item.stopReason === "aborted" ? (
        <p className="text-xs text-muted-foreground">Stopped</p>
      ) : (
        item.error && (
          <p className="text-xs whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">
            {item.error}
          </p>
        )
      )}
    </>
  );
}

function noticeText(item: PiNoticeItem): string {
  if (item.notice !== "compaction" || item.status === "failed") {
    return item.text;
  }
  return item.status === "active"
    ? "Compacting the conversation"
    : "Conversation compacted";
}

function Notice({ item }: { item: PiNoticeItem }) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 text-xs [overflow-wrap:anywhere]",
        item.status === "failed" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {item.status === "active" && <Spinner className="size-3 shrink-0" />}
      {noticeText(item)}
    </p>
  );
}

// A spine whose tip points at the middle of the first line (1.43 is the line
// height of `text-sm`), however long the prompt is.
const SPINE_TIP = "calc(0.5rem + 1.43em / 2)";
const SPINE = `polygon(0 0, 6px 0, 6px calc(${SPINE_TIP} - 7px), 13px ${SPINE_TIP}, 6px calc(${SPINE_TIP} + 7px), 6px 100%, 0 100%)`;

/** The user's own words: the only filled band in a conversation. */
function PromptText({ text }: { text: string }) {
  return (
    <div className="relative w-full overflow-hidden rounded-md bg-primary/15 py-2 pr-3 pl-6 text-sm font-semibold text-foreground">
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[13px] bg-primary"
        style={{ clipPath: SPINE }}
      />
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
    </div>
  );
}

function CommandOutput({
  item: { text, output, interactive },
  onOpenInTerminal,
}: {
  item: PiCommandItem;
  onOpenInTerminal: (command: string) => void;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <PromptText text={text} />
      {output ? (
        <pre className="w-full text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
          {output}
        </pre>
      ) : (
        !interactive && <p className="text-xs text-muted-foreground">Done</p>
      )}
      {!interactive && (
        <Button
          size="xs"
          variant="outline"
          onClick={() => onOpenInTerminal(text)}
        >
          Open in terminal
        </Button>
      )}
    </div>
  );
}

type PromptBlockProps = {
  block: PiPromptBlock;
  /** The run in progress belongs to this block. */
  live: boolean;
  onOpenInTerminal: (command: string) => void;
};

export const PromptBlock = memo(
  function PromptBlock({ block, live, onOpenInTerminal }: PromptBlockProps) {
    return (
      <article className="flex flex-col gap-3 border-b border-border/60 px-4 py-3 select-text last:border-b-0">
        {block.prompt && <PromptText text={block.prompt.text} />}
        {block.items.map((item) => {
          if (item.kind === "assistant") {
            return (
              <AssistantMessage
                key={item.id}
                item={item}
                runs={block.runs}
                live={live}
              />
            );
          }
          return item.kind === "command" ? (
            <CommandOutput
              key={item.id}
              item={item}
              onOpenInTerminal={onOpenInTerminal}
            />
          ) : (
            <Notice key={item.id} item={item} />
          );
        })}
      </article>
    );
  },
  (a, b) =>
    a.live === b.live &&
    a.onOpenInTerminal === b.onOpenInTerminal &&
    samePromptBlock(a.block, b.block),
);
