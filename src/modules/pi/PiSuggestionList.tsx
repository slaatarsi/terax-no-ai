import { cn } from "@/lib/utils";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { PiSuggestion } from "./lib/suggestions";

type Props = {
  id: string;
  items: PiSuggestion[];
  selected: number;
  onAccept: (item: PiSuggestion) => void;
};

export function PiSuggestionList({ id, items, selected, onAccept }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  // The list opens upwards; a short pane would cut off its first items.
  useLayoutEffect(() => {
    const list = listRef.current;
    const pane = list?.closest("[data-pi-pane]");
    if (!list || !pane) return;
    const room =
      list.getBoundingClientRect().bottom - pane.getBoundingClientRect().top;
    list.style.maxHeight = `min(16rem, ${room - 8}px)`;
  });
  const selectedRef = useRef<HTMLDivElement>(null);
  const selectedId = items[selected]?.id;
  useEffect(() => {
    if (selectedId) selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <div
      ref={listRef}
      id={id}
      role="listbox"
      aria-label="Suggestions"
      className="absolute bottom-full left-0 z-20 mb-2 max-h-64 w-full overflow-y-auto rounded-[8px] border border-pi-border-strong bg-popover p-1 text-xs text-popover-foreground shadow-sm"
    >
      {items.map((item, index) => (
        <div
          key={item.id}
          ref={index === selected ? selectedRef : undefined}
          id={`${id}-${index}`}
          role="option"
          tabIndex={-1}
          aria-selected={index === selected}
          // Mouse down, so the prompt box never loses the focus.
          onMouseDown={(event) => {
            event.preventDefault();
            onAccept(item);
          }}
          className={cn(
            "flex cursor-default items-center gap-3 rounded-[4px] px-2 py-1",
            index === selected
              ? "bg-accent text-accent-foreground"
              : "hover:bg-accent/50",
          )}
        >
          <span
            className={cn("truncate", item.detail && "max-w-[50%] shrink-0")}
            title={item.label}
          >
            {item.label}
          </span>
          {item.detail && (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {item.detail}
            </span>
          )}
          {item.badge && (
            <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
              {item.badge}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
