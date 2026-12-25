import { PiLogoIcon } from "@/components/piLogoIcon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MarkdownLink } from "@/modules/markdown/MarkdownLink";
import { MarkdownCode } from "@/modules/markdown/markdown-code";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  createContext,
  Fragment,
  memo,
  useCallback,
  useContext,
  useMemo,
  useRef,
} from "react";
import { Streamdown } from "streamdown";
import { blockSegments, type PiSegment } from "./lib/activity";
import {
  answeringModels,
  type PiCommandItem,
  type PiNoticeItem,
} from "./lib/conversation";
import { parseSequencePreview } from "./lib/sequencePreview";
import { type PiPromptBlock, samePromptBlock } from "./lib/view";
import { PiActivity } from "./PiActivity";
import { PiCopyButton } from "./PiCopyButton";
import { PiSequenceCard } from "./PiSequenceCard";
import { PiSequencePreview } from "./PiSequencePreview";

/** The column of the prompt box and what belongs to it: centred, padding included, that grows with the font size. */
export const CONVERSATION_COLUMN =
  "mx-auto w-full max-w-[min(820px,calc(var(--text-sm)*55))] px-4 @min-[640px]:px-6";

/** The wider column of the conversation itself. */
export const REPLY_COLUMN = cn(
  CONVERSATION_COLUMN,
  "max-w-[min(1200px,calc(var(--text-sm)*80))]",
);

/** The names of the models by their IDs. */
export const PiModelNamesContext = createContext<Map<string, string>>(
  new Map(),
);

const components = { a: MarkdownLink, code: MarkdownCode };
const controls = { table: false };

// Attribute selectors outrank the classes Streamdown puts on its own elements.
const MARKDOWN_STYLE = cn(
  "space-y-3 text-sm leading-[1.65] wrap-break-word [&_pre]:text-xs",
  "[&_[data-streamdown^=heading-]]:mt-[1.5em] [&_[data-streamdown^=heading-]]:mb-[0.5em]",
  "[&_[data-streamdown^=heading-]]:text-[1em] [&_[data-streamdown^=heading-]]:leading-[1.35]",
  "[&_h1[data-streamdown]]:text-[1.2em] [&_h2[data-streamdown]]:text-[1.1em]",
  "[&_[data-streamdown=ordered-list]]:list-outside [&_[data-streamdown=ordered-list]]:pl-[1.75em]",
  "[&_[data-streamdown=unordered-list]]:list-outside [&_[data-streamdown=unordered-list]]:pl-[1.75em]",
  "marker:text-pi-muted",
  // Code has to stand out from the card: lighter in a line, sunken in a block.
  "[&_:not(pre)>code]:bg-foreground/10 [&_.not-prose]:bg-background",
  // Tables are bare: only the lines between the rows.
  "[&_[data-streamdown=table-wrapper]]:my-3 [&_[data-streamdown=table-wrapper]]:border-0 [&_[data-streamdown=table-wrapper]]:bg-transparent [&_[data-streamdown=table-wrapper]]:p-0",
  "[&_[data-streamdown=table-wrapper]>div]:rounded-none [&_[data-streamdown=table-wrapper]>div]:border-0 [&_[data-streamdown=table-wrapper]>div]:bg-transparent",
  "[&_[data-streamdown=table-header]]:bg-transparent [&_:is(th,td)[data-streamdown]]:py-[0.55em] [&_:is(th,td)[data-streamdown]]:ps-0 [&_:is(th,td)[data-streamdown]]:pe-6",
  "[&_td[data-streamdown]:first-child]:font-semibold",
  "[&_[data-streamdown=blockquote]]:my-3 [&_[data-streamdown=blockquote]]:border-l-2 [&_[data-streamdown=blockquote]]:border-border",
  "[&_[data-streamdown=blockquote]]:pl-3 [&_[data-streamdown=blockquote]]:text-pi-secondary [&_[data-streamdown=blockquote]]:not-italic",
  // Each paragraph reads in the direction of its own text.
  "[&_:is(p,li,h1,h2,h3,h4,h5,h6,th,td)]:[unicode-bidi:plaintext]",
  "[&>*:first-child]:mt-0! [&>*:last-child]:mb-0!",
);

const TextPart = memo(function TextPart({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  // The button stays as it is while the text grows.
  const textRef = useRef(text);
  textRef.current = text;
  const copyText = useCallback(() => textRef.current, []);
  return (
    // A card, so that the start and the end of a reply stand out from the work.
    <div className="group/copy rounded-[10px] border border-border bg-pi-surface px-3 py-2.5">
      {/* A float: the first line ends before it, and it needs no row. */}
      <PiCopyButton
        text={copyText}
        label="Copy reply"
        className="float-right ml-2"
      />
      <Streamdown
        className={MARKDOWN_STYLE}
        components={components}
        controls={controls}
        tableMaxHeight={0}
        mode={streaming ? "streaming" : "static"}
        parseIncompleteMarkdown={streaming}
      >
        {text}
      </Streamdown>
    </div>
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
        // The activity line shows it while it lasts, but hides it from
        // screen readers.
        active && "sr-only",
      )}
    >
      {text}
    </p>
  );
}

/** The user's own words. Closed, the card is one line high. */
function PromptText({
  text,
  open = true,
  onToggle,
}: {
  text: string;
  open?: boolean;
  /** Set if there is a reply to open and close. */
  onToggle?: () => void;
}) {
  return (
    <div
      className={cn(
        "group/copy relative w-full rounded-[10px] border border-primary/20 bg-pi-user px-3 py-1.5 text-sm",
        !open && "hover:border-primary/40",
      )}
    >
      <div className="flex min-h-6 items-center gap-2">
        <span className="shrink-0 text-xs font-medium text-pi-secondary">
          You
        </span>
        {!open && (
          <p className="min-w-0 truncate [unicode-bidi:plaintext]">{text}</p>
        )}
        <PiCopyButton text={text} label="Copy message" className="ml-auto" />
        {onToggle && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "Collapse reply" : `Show reply to: ${text}`}
            title={open ? "Collapse reply" : "Show reply"}
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded text-pi-muted outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
              // The whole card opens it. Once open, its text can be selected.
              !open && "after:absolute after:inset-0",
            )}
            onClick={onToggle}
          >
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              size={14}
              className={cn("shrink-0", open && "rotate-90")}
            />
          </button>
        )}
      </div>
      {open && (
        <p className="pb-1 whitespace-pre-wrap [overflow-wrap:anywhere] [unicode-bidi:plaintext]">
          {text}
        </p>
      )}
    </div>
  );
}

/** Who answered: once per block, above the first thing Pi did. */
function Identity({ models }: { models: string[] }) {
  const names = useContext(PiModelNamesContext);
  return (
    <p className="flex items-center gap-1.5 text-xs text-pi-muted">
      <HugeiconsIcon icon={PiLogoIcon} size={14} className="shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-medium text-pi-secondary">Pi</span>
        {models.length > 0 &&
          ` · ${models.map((id) => names.get(id) ?? id).join(", ")}`}
      </span>
    </p>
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
  /** Closed, only the prompt and the card of a sequence are left. */
  open: boolean;
  onToggle: (id: number, open: boolean) => void;
  onOpenInTerminal: (command: string) => void;
};

function isSequence(segment: PiSegment): boolean {
  return segment.type === "item" && segment.item.kind === "sequence";
}

export const PromptBlock = memo(
  function PromptBlock({
    block,
    live,
    open: wantsOpen,
    onToggle,
    onOpenInTerminal,
  }: PromptBlockProps) {
    const open = wantsOpen || !block.prompt;
    const segments = blockSegments(block, live);
    const hasReply = segments.some((segment) => !isSequence(segment));
    const visible = open ? segments : segments.filter(isSequence);
    const firstOfPi = visible.findIndex((segment) => segment.type !== "item");
    return (
      <article
        data-block={block.id}
        className={cn(
          REPLY_COLUMN,
          // The same open and closed, so that a prompt stays put when toggled.
          "flex flex-col gap-3 py-4 select-text",
        )}
      >
        {block.prompt && (
          <PromptText
            text={block.prompt.text}
            // Without a reply nothing could open the rest of the text.
            open={open || !hasReply}
            onToggle={hasReply ? () => onToggle(block.id, !open) : undefined}
          />
        )}
        {visible.map((segment, index) => (
          <Fragment key={segment.id}>
            {index === firstOfPi && (
              <Identity models={answeringModels(block.items)} />
            )}
            <Segment segment={segment} onOpenInTerminal={onOpenInTerminal} />
          </Fragment>
        ))}
      </article>
    );
  },
  (a, b) =>
    a.live === b.live &&
    a.open === b.open &&
    a.onToggle === b.onToggle &&
    a.onOpenInTerminal === b.onOpenInTerminal &&
    samePromptBlock(a.block, b.block),
);
