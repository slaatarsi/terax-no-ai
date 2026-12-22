import { Button } from "@/components/ui/button";
import { ArrowDown02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PiConversation } from "./lib/conversation";
import { followsOutput, groupPromptBlocks } from "./lib/view";
import { PromptBlock } from "./PiMessage";

type Props = {
  conversation: PiConversation;
  /** Must be stable: every block is drawn again when it changes. */
  onOpenInTerminal: (command: string) => void;
  /** Shown after the last block: start, empty and exit states. */
  children: ReactNode;
};

export function PiConversationView({
  conversation,
  onOpenInTerminal,
  children,
}: Props) {
  const { items, tools, steering, followUp, status } = conversation;
  const blocks = useMemo(() => groupPromptBlocks(items, tools), [items, tools]);
  const queued = [...steering, ...followUp];

  const scrollerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastTopRef = useRef(0);
  const followingRef = useRef(true);
  const [following, setFollowing] = useState(true);

  const follow = useCallback((next: boolean) => {
    followingRef.current = next;
    setFollowing(next);
  }, []);
  const scrollToEnd = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
    lastTopRef.current = scroller.scrollTop;
  }, []);

  // Sizes, not renders: code blocks and window resizes change the height too.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const observer = new ResizeObserver(() => {
      if (followingRef.current) scrollToEnd();
    });
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, [scrollToEnd]);

  const onScroll = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    follow(followsOutput(followingRef.current, lastTopRef.current, scroller));
    lastTopRef.current = scroller.scrollTop;
  };

  return (
    <div className="relative min-h-0 flex-1">
      <section
        ref={scrollerRef}
        aria-label="Pi conversation"
        className="h-full overflow-y-auto"
        onScroll={onScroll}
      >
        <div ref={contentRef}>
          {blocks.map((block, index) => (
            <PromptBlock
              key={block.id}
              block={block}
              live={status === "running" && index === blocks.length - 1}
              onOpenInTerminal={onOpenInTerminal}
            />
          ))}
          {queued.length > 0 && (
            <ul aria-label="Queued prompts" className="px-4 py-3 select-text">
              {queued.map((text, index) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: queued texts have no ID and can repeat.
                  key={index}
                  className="flex items-start gap-2 text-sm text-muted-foreground"
                >
                  <span className="shrink-0 text-xs leading-5">Queued</span>
                  <p className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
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
        <Button
          size="xs"
          variant="secondary"
          className="absolute bottom-3 left-1/2 -translate-x-1/2"
          onClick={() => {
            follow(true);
            scrollToEnd();
          }}
        >
          <HugeiconsIcon icon={ArrowDown02Icon} />
          Jump to latest
        </Button>
      )}
    </div>
  );
}
