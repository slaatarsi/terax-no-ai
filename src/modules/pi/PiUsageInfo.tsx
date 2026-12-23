import { Button } from "@/components/ui/button";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PiUsagePart } from "./lib/view";

export function PiUsageInfo({ usage }: { usage: PiUsagePart[] }) {
  // Screen readers get no hover card, so the button names the figures itself.
  const summary = usage.map(({ label, text }) => `${label} ${text}`).join(", ");
  return (
    <HoverCard openDelay={100} closeDelay={100}>
      <HoverCardTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Session usage: ${summary}`}
          className="-mx-1.5 -my-1 shrink-0 rounded-md"
        >
          <HugeiconsIcon icon={InformationCircleIcon} />
        </Button>
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        align="start"
        className="w-auto min-w-48 rounded-xl px-3 py-2.5 text-xs"
      >
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5">
          {usage.map(({ label, text }) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right tabular-nums">{text}</dd>
            </div>
          ))}
        </dl>
      </HoverCardContent>
    </HoverCard>
  );
}
