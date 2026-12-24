import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { HelpCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { stripAnsi } from "./lib/conversation";
import {
  dialogKeyAction,
  nextChoice,
  type PiDialogAnswer,
} from "./lib/dialogs";
import type { PiDialogRequest } from "./lib/protocol";
import { CONVERSATION_COLUMN } from "./PiMessage";

type Props = {
  dialog: PiDialogRequest;
  visible: boolean;
  /** How many other dialogs wait behind this one. */
  waiting: number;
  onAnswer: (answer: PiDialogAnswer) => void;
};

/** Render with the dialog's ID as key: the text belongs to one dialog. */
export function PiDialog({ dialog, visible, waiting, onAnswer }: Props) {
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [text, setText] = useState(
    dialog.method === "editor" ? (dialog.prefill ?? "") : "",
  );

  // Not the first choice: a dialog can appear while the user types, and Enter
  // or Space would then answer it.
  useEffect(() => {
    if (visible) (fieldRef.current ?? rootRef.current)?.focus();
  }, [visible]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const inField = event.target === fieldRef.current;
    const action = dialogKeyAction(event.nativeEvent, dialog.method);
    if (action === "cancel" || (action === "submit" && inField)) {
      event.preventDefault();
      event.stopPropagation();
      onAnswer(action === "cancel" ? null : text);
      return;
    }
    if (inField) return;
    const choices = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-choice]"),
    );
    const current = choices.indexOf(document.activeElement as HTMLElement);
    const next = nextChoice(event.key, current, choices.length);
    if (next === null) return;
    event.preventDefault();
    choices[next].focus();
  };

  return (
    <div className={cn(CONVERSATION_COLUMN, "shrink-0 pb-3")}>
      <div
        ref={rootRef}
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="flex flex-col gap-2 rounded-lg border border-pi-border-strong bg-pi-surface p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <div className="flex items-start gap-2">
          <HugeiconsIcon
            icon={HelpCircleIcon}
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-warning"
          />
          <p
            id={titleId}
            className="max-h-32 min-w-0 flex-1 overflow-auto font-medium whitespace-pre-wrap select-text [overflow-wrap:anywhere]"
          >
            {stripAnsi(dialog.title)}
          </p>
          {waiting > 0 && (
            <span className="shrink-0 text-xs leading-5 text-muted-foreground">
              {waiting} more
            </span>
          )}
        </div>
        {dialog.method === "confirm" && dialog.message && (
          <p className="max-h-48 overflow-auto whitespace-pre-wrap text-muted-foreground select-text [overflow-wrap:anywhere]">
            {stripAnsi(dialog.message)}
          </p>
        )}
        {dialog.method === "select" && (
          <div className="flex max-h-60 flex-col gap-1 overflow-auto p-0.5">
            {dialog.options.map((option, index) => (
              <Button
                // biome-ignore lint/suspicious/noArrayIndexKey: options are fixed and can repeat.
                key={index}
                data-choice
                size="sm"
                variant="outline"
                className="h-auto min-h-7 justify-start text-left whitespace-pre-wrap [overflow-wrap:anywhere]"
                onClick={() => onAnswer(option)}
              >
                {stripAnsi(option)}
              </Button>
            ))}
          </div>
        )}
        {dialog.method === "input" && (
          <Input
            ref={fieldRef}
            aria-labelledby={titleId}
            placeholder={dialog.placeholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
        {dialog.method === "editor" && (
          <Textarea
            ref={fieldRef}
            aria-labelledby={titleId}
            className="max-h-72 min-h-24"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
        <div className="flex gap-2">
          {dialog.method === "confirm" && (
            <>
              <Button data-choice size="sm" onClick={() => onAnswer(true)}>
                Yes
              </Button>
              <Button
                data-choice
                size="sm"
                variant="outline"
                onClick={() => onAnswer(false)}
              >
                No
              </Button>
            </>
          )}
          {(dialog.method === "input" || dialog.method === "editor") && (
            <Button
              size="sm"
              title={dialog.method === "editor" ? "Ctrl+Enter" : "Enter"}
              onClick={() => onAnswer(text)}
            >
              Submit
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            title="Escape"
            onClick={() => onAnswer(null)}
          >
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
