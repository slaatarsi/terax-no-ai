import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { MarkdownLink } from "@/modules/markdown/MarkdownLink";
import { MarkdownCode } from "@/modules/markdown/markdown-code";
import { memo, useMemo } from "react";
import { Streamdown } from "streamdown";
import { blockSegments, type PiSegment } from "./lib/activity";
import type { PiCommandItem, PiNoticeItem } from "./lib/conversation";
import { parseSequencePreview } from "./lib/sequencePreview";
import { type PiPromptBlock, samePromptBlock } from "./lib/view";
import { PiActivity } from "./PiActivity";
import { PiSequenceCard } from "./PiSequenceCard";
import { PiSequencePreview } from "./PiSequencePreview";

/** One centred column of about 85 characters that grows with the font size. */
export const CONVERSATION_COLUMN =
  "mx-auto w-full max-w-[calc(var(--text-sm)*46)]";

const components = { a: MarkdownLink, code: MarkdownCode };

// Attribute selectors outrank the classes Streamdown puts on its own elements.
const MARKDOWN_STYLE = cn(
  "text-sm leading-[1.65] wrap-break-word [&_pre]:text-xs",
  "[&_[data-streamdown^=heading-]]:mt-[1.5em] [&_[data-streamdown^=heading-]]:mb-[0.5em]",
  "[&_[data-streamdown^=heading-]]:text-[1em] [&_[data-streamdown^=heading-]]:leading-[1.35]",
  "[&_h1[data-streamdown]]:text-[1.35em] [&_h2[data-streamdown]]:text-[1.2em] [&_h3[data-streamdown]]:text-[1.08em]",
  "[&_[data-streamdown=ordered-list]]:list-outside [&_[data-streamdown=ordered-list]]:pl-[1.75em]",
  "[&_[data-streamdown=unordered-list]]:list-outside [&_[data-streamdown=unordered-list]]:pl-[1.75em]",
  "marker:text-muted-foreground [&_[data-streamdown=blockquote]]:not-italic",
  "[&>*:first-child]:mt-0! [&>*:last-child]:mb-0!",
);

const TextPart = memo(function TextPart({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  return (
    <Streamdown
      className={MARKDOWN_STYLE}
      components={components}
      mode={streaming ? "streaming" : "static"}
      parseIncompleteMarkdown={streaming}
    >
      {text}
    </Streamdown>
  );
});

function noticeText(item: PiNoticeItem): string {
  if (item.notice !== "compaction" || item.status === "failed") {
    return item.text;
  }
  return item.status === "active"
    ? "Compacting the conversation"
    : "Conversation compacted";
}

function StatusLine({
  text,
  active,
  failed,
}: {
  text: string;
  active: boolean;
  failed: boolean;
}) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 text-xs [overflow-wrap:anywhere]",
        failed ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {active && <Spinner className="size-3 shrink-0" />}
      {text}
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
  const preview = useMemo(
    () => parseSequencePreview(text, output),
    [text, output],
  );
  if (preview) {
    return (
      <div className="flex flex-col gap-2">
        <PromptText text={text} />
        <PiSequencePreview command={text} preview={preview} />
      </div>
    );
  }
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

function Segment({
  segment,
  onOpenInTerminal,
}: {
  segment: PiSegment;
  onOpenInTerminal: (command: string) => void;
}) {
  switch (segment.type) {
    case "activity":
      return <PiActivity {...segment} />;
    case "text":
      return <TextPart text={segment.text} streaming={segment.streaming} />;
    case "stopped":
      return <p className="text-xs text-muted-foreground">Stopped</p>;
    case "error":
      return (
        <p className="text-xs whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">
          {segment.text}
        </p>
      );
    case "item": {
      const { item } = segment;
      if (item.kind === "command") {
        return (
          <CommandOutput item={item} onOpenInTerminal={onOpenInTerminal} />
        );
      }
      if (item.kind === "sequence") return <PiSequenceCard run={item.run} />;
      return (
        <StatusLine
          text={noticeText(item)}
          active={item.status === "active"}
          failed={item.status === "failed"}
        />
      );
    }
  }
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
      <article
        data-block={block.id}
        className={cn(
          CONVERSATION_COLUMN,
          "flex flex-col gap-3 border-b border-border/60 px-4 py-5 select-text last:border-b-0",
        )}
      >
        {block.prompt && <PromptText text={block.prompt.text} />}
        {blockSegments(block, live).map((segment) => (
          <Segment
            key={segment.id}
            segment={segment}
            onOpenInTerminal={onOpenInTerminal}
          />
        ))}
      </article>
    );
  },
  (a, b) =>
    a.live === b.live &&
    a.onOpenInTerminal === b.onOpenInTerminal &&
    samePromptBlock(a.block, b.block),
);
