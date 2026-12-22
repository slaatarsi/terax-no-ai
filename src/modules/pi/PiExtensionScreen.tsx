import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { PiScreen } from "./lib/extensionScreens";

const TerminalScreen = lazy(
  () => import("@/modules/terminal/ghostty/TerminalScreen"),
);

type Props = {
  screen: PiScreen;
  /** Only the last opened screen shows; the others stay mounted. */
  top: boolean;
  /** Whether the Pi tab itself is visible. */
  visible: boolean;
  /** A native dialog has the focus meanwhile. */
  dialogOpen: boolean;
};

export function PiExtensionScreen({ screen, top, visible, dialogOpen }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const focused = top && visible && !dialogOpen;

  // Until the terminal takes the focus, and after it failed: Escape must not
  // reach the prompt box, where it stops Pi.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a failed terminal takes the focus with it
  useEffect(() => {
    const root = rootRef.current;
    if (focused && !root?.contains(document.activeElement)) root?.focus();
  }, [focused, error]);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label="Extension screen"
      tabIndex={-1}
      className={cn(
        "absolute inset-2 flex flex-col overflow-hidden rounded-lg border border-border bg-background shadow-lg outline-none",
        !top && "invisible",
      )}
    >
      <div className="flex shrink-0 justify-end border-b border-border/60 p-1">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Close extension screen"
          title="Close extension screen"
          onClick={screen.close}
        >
          <HugeiconsIcon icon={Cancel01Icon} />
        </Button>
      </div>
      <div className="min-h-0 flex-1 p-1">
        {error === null ? (
          <Suspense fallback={<Spinner className="m-3 size-3" />}>
            <TerminalScreen
              subscribe={screen.subscribe}
              onInput={screen.input}
              onResize={screen.resize}
              visible={top && visible}
              focused={focused}
              onError={setError}
            />
          </Suspense>
        ) : (
          <p
            role="alert"
            className="p-3 text-sm text-destructive select-text [overflow-wrap:anywhere]"
          >
            The extension screen cannot be shown: {error}
          </p>
        )}
      </div>
    </div>
  );
}
