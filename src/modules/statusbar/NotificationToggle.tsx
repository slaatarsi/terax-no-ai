import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/modules/settings/preferences";
import { setPiNotifications } from "@/modules/settings/store";
import {
  Notification03Icon,
  NotificationOff03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

/** For all Pi tabs at once. */
export function NotificationToggle() {
  const on = usePreferencesStore((s) => s.piNotifications);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Pi notifications"
          aria-pressed={on}
          className={cn("shrink-0", !on && "text-muted-foreground")}
          onClick={() => void setPiNotifications(!on)}
        >
          <HugeiconsIcon
            icon={on ? Notification03Icon : NotificationOff03Icon}
            size={14}
            strokeWidth={2}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-[11px]">
        {on
          ? "Pi notifications are on. Click to turn them off."
          : "Pi notifications are off. Click to turn them on."}
      </TooltipContent>
    </Tooltip>
  );
}
