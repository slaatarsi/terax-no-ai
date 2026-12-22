import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ArrowUp02Icon, StopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { PiConversation } from "./lib/conversation";
import {
  errorText,
  type PiStopResult,
  promptCommand,
  promptKeyAction,
  restoreDraft,
} from "./lib/view";

type Props = {
  status: PiConversation["status"];
  visible: boolean;
  /** A dialog above the box takes the focus. */
  dialogOpen: boolean;
  editorText: PiConversation["editorText"];
  onSend: (text: string) => Promise<void>;
  onStop: (onAbortError: (error: string) => void) => Promise<PiStopResult>;
};

export function PiPromptBox({
  status,
  visible,
  dialogOpen,
  editorText,
  onSend,
  onStop,
}: Props) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const running = status === "running";
  const canSend = promptCommand(draft, status) !== null;

  const wasVisibleRef = useRef(false);
  useEffect(() => {
    const appeared = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!visible || dialogOpen) return;
    // A closed dialog leaves the focus on the page; elsewhere it stays put.
    if (appeared || document.activeElement === document.body) {
      inputRef.current?.focus();
    }
  }, [visible, dialogOpen]);

  useEffect(() => {
    if (editorText) setDraft((current) => current || editorText.text);
  }, [editorText]);

  const send = async () => {
    if (!canSend) return;
    setDraft("");
    setError(null);
    try {
      await onSend(draft);
    } catch (e) {
      setDraft((current) => restoreDraft([draft], current));
      setError(errorText(e));
    }
  };

  const stop = async () => {
    setError(null);
    const result = await onStop(setError);
    setDraft((current) => restoreDraft(result.restored, current));
    if (result.error) setError(result.error);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const action = promptKeyAction(event.nativeEvent, running);
    if (!action) return;
    event.preventDefault();
    void (action === "send" ? send() : stop());
  };

  return (
    <div className="shrink-0 border-t border-border/60 bg-foreground/[0.02] px-4 py-3">
      {error && (
        <p
          role="alert"
          className="mb-2 text-xs text-destructive select-text [overflow-wrap:anywhere]"
        >
          {error}
        </p>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          ref={inputRef}
          rows={1}
          aria-label="Prompt"
          placeholder={running ? "Steer Pi, or press Escape to stop" : "Ask Pi"}
          className="max-h-48 min-h-8 rounded-lg px-3 py-1.5"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {running && (
          <Button
            size="icon-sm"
            variant="destructive"
            aria-label="Stop Pi"
            title="Stop Pi"
            onClick={() => void stop()}
          >
            <HugeiconsIcon icon={StopIcon} />
          </Button>
        )}
        <Button
          size="icon-sm"
          aria-label="Send prompt"
          title="Send prompt"
          disabled={!canSend}
          onClick={() => void send()}
        >
          <HugeiconsIcon icon={ArrowUp02Icon} />
        </Button>
      </div>
    </div>
  );
}
