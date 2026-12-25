import { Spinner } from "@/components/ui/spinner";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { usePiTabStatusStore } from "./lib/tabStatus";

/** Whether the Pi of a tab works or is done; nothing for other tabs. */
export function PiTabStatus({ tabId }: { tabId: number }) {
  const status = usePiTabStatusStore((s) => s.statuses[tabId]);
  if (status === "working") {
    return (
      <Spinner
        role="img"
        aria-label="Working"
        className="size-3.5 shrink-0 text-primary"
      />
    );
  }
  if (status === "done") {
    return (
      <HugeiconsIcon
        icon={Tick02Icon}
        size={14}
        strokeWidth={2}
        role="img"
        aria-label="Done"
        className="shrink-0 text-success"
      />
    );
  }
  return null;
}
