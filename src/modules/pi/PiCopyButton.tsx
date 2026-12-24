import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CheckmarkCircle01Icon, CopyIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type Props = {
  /** A function when the text is costly to put together. */
  text: string | (() => string);
  label: string;
  className?: string;
};

/** Shown on hover of the nearest `group/copy`, and on focus. */
export const PiCopyButton = memo(function PiCopyButton({
  text,
  label,
  className,
}: Props) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(0);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        typeof text === "string" ? text : text(),
      );
    } catch {
      toast.error("Could not copy the text");
      return;
    }
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    // Above the area of a closed card that opens it.
    <span
      className={cn(
        "relative z-10 shrink-0 opacity-0 transition-opacity duration-(--dur-fast) group-hover/copy:opacity-100 focus-within:opacity-100",
        copied && "opacity-100",
        className,
      )}
    >
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className="text-pi-muted hover:text-foreground"
        aria-label={label}
        title={label}
        onClick={copy}
      >
        <HugeiconsIcon icon={copied ? CheckmarkCircle01Icon : CopyIcon} />
      </Button>
      <span
        role="status"
        className={cn(
          "absolute top-1/2 right-full -translate-y-1/2 text-xs text-foreground",
          copied && "mr-1 rounded bg-popover px-1.5",
        )}
      >
        {copied && "Copied"}
      </span>
    </span>
  );
});
