import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ArrowDown01Icon,
  ArrowDown02Icon,
  ArrowUp01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  modelNames,
  type PiConversation,
  type PiUserItem,
} from "./lib/conversation";
import {
  followOutput,
  hasNewActivity,
  isAtEnd,
  promptTarget,
} from "./lib/scroll";
import { type PiSequenceRun, stepPrompt } from "./lib/sequence";
import { followsOutput, groupPromptBlocks } from "./lib/view";
import {
  CONVERSATION_COLUMN,
  PiModelNamesContext,
  PromptBlock,
} from "./PiMessage";
import { PiSequenceControls } from "./PiSequenceActions";
import { PiSequenceBar } from "./PiSequenceBar";
import { PiStepJumpContext } from "./PiSequenceCard";

type Props = {
  conversation: PiConversation;
  /** Must be stable: every block is drawn again when it changes. */
  onOpenInTerminal: (command: string) => void;
  onSend: (text: string) => Promise<void>;
  /** Shown after the last block: start, empty and exit states. */
  children: ReactNode;
};

/** The element's top in the scroll coordinates of `scroller`. */
function scrollOffset(scroller: HTMLElement, element: Element): number {
  return (
    element.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop
  );
}

function findPrompt(
  scroller: HTMLElement,
  content: HTMLElement,
  direction: "previous" | "next",
): number | null {
  const articles = [...content.querySelectorAll(":scope > article")];
  const tops = articles.map((article) => scrollOffset(scroller, article));
  return promptTarget(tops, direction, scroller);
}

/** The prompts of specs: the same array until one is added or removed. */
function useStepPrompts(items: PiConversation["items"]): PiUserItem[] {
  const [prompts, setPrompts] = useState<PiUserItem[]>([]);
  const next = items.filter(
    (item): item is PiUserItem => item.kind === "user" && !!item.step,
  );
  if (
    next.length === prompts.length &&
    next.every((prompt, index) => prompt === prompts[index])
  ) {
    return prompts;
  }
  setPrompts(next);
  return next;
}

function newestRun(items: PiConversation["items"]): PiSequenceRun | null {
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index];
    if (item.kind === "sequence") return item.run;
  }
  return null;
}

export function PiConversationView({
  conversation,
  onOpenInTerminal,
  onSend,
  children,
}: Props) {
  const { items, tools, steering, followUp, status } = conversation;
  const { model, modelOptions } = conversation;
  // A context, so that a new name draws the identity lines and not the blocks.
  const names = useMemo(
    () => modelNames({ model, modelOptions }),
    [model, modelOptions],
  );
  const blocks = useMemo(() => groupPromptBlocks(items, tools), [items, tools]);
  const queued = [
    ...steering.map((text) => ({ kind: "Steering", text })),
    ...followUp.map((text) => ({ kind: "Follow-up", text })),
  ];
  const run = newestRun(items);

  const scrollerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastTopRef = useRef(0);
  const followingRef = useRef(true);
  const itemsRef = useRef(items);
  /** What was there when the user left the end; null while the view follows. */
  const [leftItems, setLeftItems] = useState<PiConversation["items"] | null>(
    null,
  );
  const following = leftItems === null;
  const newActivity = leftItems !== null && hasNewActivity(leftItems, items);
  const [hasPrevious, setHasPrevious] = useState(false);
  const [hasNext, setHasNext] = useState(false);

  const follow = useCallback((next: boolean) => {
    followingRef.current = next;
    const drawn = itemsRef.current;
    setLeftItems((left) => (next ? null : (left ?? drawn)));
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (next || !scroller || !content) return;
    setHasPrevious(findPrompt(scroller, content, "previous") !== null);
    setHasNext(findPrompt(scroller, content, "next") !== null);
  }, []);
  const scrollTo = useCallback((top: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollTop = top;
    lastTopRef.current = scroller.scrollTop;
  }, []);
  const jumpToLatest = useCallback(() => {
    scrollTo(scrollerRef.current?.scrollHeight ?? 0);
    follow(true);
  }, [follow, scrollTo]);

  const latestId = blocks[blocks.length - 1]?.id;
  // The user did not send the prompt of a spec, and may be reading.
  const automatic = !!blocks[blocks.length - 1]?.prompt?.step;
  const [seenLatestId, setSeenLatestId] = useState(latestId);
  /** What the user opened or closed; otherwise only the latest block is open. */
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
  if (latestId !== seenLatestId) {
    setSeenLatestId(latestId);
    if (latestId === undefined) setToggled({});
    else if (seenLatestId !== undefined) {
      const reading = automatic && !following;
      setToggled((all) => ({
        ...all,
        [seenLatestId]: reading && (all[seenLatestId] ?? true),
      }));
    }
  }
  const toggleBlock = useCallback((id: number, open: boolean) => {
    setToggled((all) => ({ ...all, [id]: open }));
  }, []);

  useLayoutEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Sizes, not renders: code blocks and window resizes change the height too.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const observer = new ResizeObserver((entries) => {
      if (!followingRef.current) {
        follow(isAtEnd(scroller));
        return;
      }
      // Only output can outgrow the view, not a line that appears below it.
      const newest =
        entries.some(({ target }) => target === content) &&
        content.querySelector(":scope > article:last-of-type > :last-child");
      const output = followOutput(
        scroller,
        newest ? scrollOffset(scroller, newest) : 0,
      );
      scrollTo(output.top);
      follow(output.following);
    });
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, [follow, scrollTo]);

  // A loaded session arrives in one render, so it counts as one new prompt.
  const lastPromptId = blocks[blocks.length - 1]?.prompt?.id;
  useLayoutEffect(() => {
    if (automatic && !followingRef.current) return;
    if (lastPromptId !== undefined) jumpToLatest();
  }, [lastPromptId, automatic, jumpToLatest]);

  const onScroll = () => {
    const scroller = scrollerRef.current;
    // The event of our own scrolling, which already chose whether to follow.
    if (!scroller || scroller.scrollTop === lastTopRef.current) return;
    follow(followsOutput(followingRef.current, lastTopRef.current, scroller));
    lastTopRef.current = scroller.scrollTop;
  };

  // Enter and Space on a button arrive as clicks too.
  const onClickCapture = (event: MouseEvent) => {
    if (!(event.target as Element).closest("[aria-expanded]")) return;
    followingRef.current = false;
    requestAnimationFrame(() => {
      if (scrollerRef.current) follow(isAtEnd(scrollerRef.current));
    });
  };

  const goToPrompt = (direction: "previous" | "next") => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const top = findPrompt(scroller, content, direction);
    if (top === null) return;
    scrollTo(top);
    follow(isAtEnd(scroller));
  };

  const jumpTo = useCallback(
    (selector: string) => {
      const scroller = scrollerRef.current;
      const found = contentRef.current?.querySelectorAll(selector);
      const element = found?.[found.length - 1];
      if (!scroller || !element) return;
      scrollTo(scrollOffset(scroller, element));
      follow(isAtEnd(scroller));
    },
    [follow, scrollTo],
  );

  const stepPrompts = useStepPrompts(items);
  const stepJump = useCallback(
    (run: string, id: string) => {
      const prompt = stepPrompt(stepPrompts, run, id);
      if (!prompt) return null;
      return () => {
        // Its full height has to be there before the view scrolls to it.
        flushSync(() => toggleBlock(prompt.id, true));
        jumpTo(`:scope > article[data-block="${prompt.id}"]`);
      };
    },
    [stepPrompts, jumpTo, toggleBlock],
  );

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    goToPrompt(event.key === "ArrowUp" ? "previous" : "next");
  };

  return (
    <PiSequenceControls
      run={status === "exited" ? null : run}
      exited={status === "exited"}
      onSend={onSend}
    >
      <div className="relative min-h-0 flex-1">
        <section
          ref={scrollerRef}
          aria-label="Pi conversation"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the focus lets the keyboard scroll it.
          tabIndex={0}
          className="h-full overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
          onScroll={onScroll}
          onClickCapture={onClickCapture}
          onKeyDown={onKeyDown}
        >
          <div ref={contentRef}>
            <PiModelNamesContext value={names}>
              <PiStepJumpContext value={stepJump}>
                {blocks.map((block, index) => (
                  <PromptBlock
                    key={block.id}
                    block={block}
                    live={status === "running" && index === blocks.length - 1}
                    open={toggled[block.id] ?? block.id === latestId}
                    onToggle={toggleBlock}
                    onOpenInTerminal={onOpenInTerminal}
                  />
                ))}
              </PiStepJumpContext>
            </PiModelNamesContext>
            {queued.length > 0 && (
              <ul
                aria-label="Queued prompts"
                className={cn(CONVERSATION_COLUMN, "py-3 select-text")}
              >
                {queued.map(({ kind, text }, index) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: queued texts have no ID and can repeat.
                    key={index}
                    className="flex items-start gap-2 text-sm text-muted-foreground"
                  >
                    <span className="min-w-[5em] shrink-0 text-xs leading-5">
                      {kind}
                    </span>
                    <p className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] [unicode-bidi:plaintext]">
                      {text}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {children}
          </div>
        </section>
        {!following && (
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-md border border-border bg-popover p-1">
            <Button
              size="icon-xs"
              variant="ghost"
              className="rounded-sm"
              aria-label="Previous prompt"
              title="Previous prompt"
              disabled={!hasPrevious}
              onClick={() => goToPrompt("previous")}
            >
              <HugeiconsIcon icon={ArrowUp01Icon} />
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              className="rounded-sm"
              aria-label="Next prompt"
              title="Next prompt"
              disabled={!hasNext}
              onClick={() => goToPrompt("next")}
            >
              <HugeiconsIcon icon={ArrowDown01Icon} />
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="rounded-sm"
              onClick={jumpToLatest}
            >
              {newActivity ? (
                <span
                  aria-hidden
                  className="mx-0.5 size-1.5 rounded-full bg-primary"
                />
              ) : (
                <HugeiconsIcon icon={ArrowDown02Icon} />
              )}
              {newActivity ? "New activity" : "Jump to latest"}
            </Button>
          </div>
        )}
      </div>
      {run && (
        <PiSequenceBar run={run} onShow={() => jumpTo("[data-sequence]")} />
      )}
    </PiSequenceControls>
  );
}
