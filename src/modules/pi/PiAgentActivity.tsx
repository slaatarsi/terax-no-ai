import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { HelpCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo } from "react";
import type { PiAgentActivity as Activity } from "./lib/agentActivity";
import { CONVERSATION_COLUMN } from "./PiMessage";

type Props = { activity: Activity | null };

/** Pi writes far more often than what it does changes. */
function sameActivity({ activity: a }: Props, { activity: b }: Props): boolean {
  return (
    a === b ||
    (a?.text === b?.text &&
      a?.detail === b?.detail &&
      a?.question === b?.question &&
      a?.announcement === b?.announcement)
  );
}

export const PiAgentActivity = memo(function PiAgentActivity({
  activity,
}: Props) {
  return (
    <div className="shrink-0">
      {/* Always there: a region that arrives with its text is not announced. */}
      <span role="status" className="sr-only">
        {activity?.announcement}
      </span>
      {activity && (
        // The conversation holds the same details for screen readers.
        <div
          aria-hidden
          className={cn(
            CONVERSATION_COLUMN,
            "flex items-center gap-2 py-1.5 text-xs text-pi-secondary",
          )}
        >
          {activity.question ? (
            <HugeiconsIcon
              icon={HelpCircleIcon}
              className="size-3.5 shrink-0 text-warning"
            />
          ) : (
            <Spinner
              role="presentation"
              className="size-3.5 shrink-0 text-primary"
            />
          )}
          <span className="min-w-0 flex-1 truncate" title={activity.text}>
            {activity.text}
          </span>
          {activity.detail && (
            <span className="shrink-0 text-pi-muted">{activity.detail}</span>
          )}
        </div>
      )}
    </div>
  );
}, sameActivity);
