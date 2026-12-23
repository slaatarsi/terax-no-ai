import { Button } from "@/components/ui/button";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { type PiSequenceRun, sequenceActions } from "./lib/sequence";
import { errorText } from "./lib/view";

export const PiSequenceControlContext = createContext<{
  run: PiSequenceRun | null;
  /** A command was sent, and neither answered nor followed by a change. */
  busy: boolean;
  /** Pi has ended, so nothing can be sent. */
  exited: boolean;
  execute: (command: string) => void;
} | null>(null);

type ProviderProps = {
  /** The run that can be controlled: the newest one, while Pi is alive. */
  run: PiSequenceRun | null;
  exited?: boolean;
  onSend: (text: string) => Promise<void>;
  children: ReactNode;
};

/** One state for the card and the bar, so that neither repeats the other. */
export function PiSequenceControls({
  run,
  exited = false,
  onSend,
  children,
}: ProviderProps) {
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [sent, setSent] = useState<{ run: PiSequenceRun | null } | null>(null);
  const busy = sent !== null && sent.run === run;
  const control = useMemo(() => {
    const execute = async (command: string) => {
      const mine = { run };
      setSent(mine);
      try {
        await onSendRef.current(command);
      } catch (e) {
        // Closing the tab during a run rejects the command that started it.
        if (mountedRef.current) toast.error(errorText(e));
      } finally {
        setSent((current) => (current === mine ? null : current));
      }
    };
    return { run, busy, exited, execute };
  }, [run, busy, exited]);
  return (
    <PiSequenceControlContext value={control}>
      {children}
    </PiSequenceControlContext>
  );
}

export function PiSequenceActions({ run }: { run: PiSequenceRun }) {
  const control = useContext(PiSequenceControlContext);
  const actions = control?.run === run ? sequenceActions(run) : [];
  if (!control || actions.length === 0) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
      {actions.map(({ label, command }, index) => (
        <Button
          key={command}
          size="xs"
          variant={index === 0 ? "secondary" : "ghost"}
          disabled={control.busy}
          onClick={(event) => {
            // Pi can answer within a double click, whose second half would
            // then hit this button again or the one that took its place.
            if (event.detail < 2) control.execute(command);
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
