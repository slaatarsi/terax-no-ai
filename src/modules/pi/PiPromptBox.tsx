import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ArrowUp02Icon, StopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PiConversation } from "./lib/conversation";
import {
  insertAtSelection,
  pastedImages,
  savePastedImages,
} from "./lib/pasteImage";
import {
  acceptSuggestion,
  findToken,
  type PiSuggestion,
} from "./lib/suggestions";
import { usePiSuggestions } from "./lib/usePiSuggestions";
import {
  errorText,
  type PiRequest,
  type PiStopResult,
  promptCommand,
  promptKeyAction,
  restoreDraft,
  suggestionKeyAction,
} from "./lib/view";
import { PiSuggestionList } from "./PiSuggestionList";

type Props = {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  status: PiConversation["status"];
  cwd: string;
  visible: boolean;
  /** A dialog or extension screen above the box takes the focus. */
  overlayOpen: boolean;
  editorText: PiConversation["editorText"];
  onRequest: PiRequest;
  onSend: (text: string) => Promise<void>;
  onStop: (onAbortError: (error: string) => void) => Promise<PiStopResult>;
};

export function PiPromptBox({
  inputRef,
  status,
  cwd,
  visible,
  overlayOpen,
  editorText,
  onRequest,
  onSend,
  onStop,
}: Props) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const running = status === "running";
  const canSend = promptCommand(draft, status) !== null;

  const listId = useId();
  const [cursor, setCursor] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [selection, setSelection] = useState({ key: "", index: 0 });
  const token = useMemo(
    () => (focused && canSend ? findToken(draft, cursor) : null),
    [focused, canSend, draft, cursor],
  );
  const { items, stale } = usePiSuggestions(token, cwd, onRequest);
  const tokenKey = token && `${token.kind}:${token.from}`;
  const open = token !== null && items.length > 0 && dismissed !== tokenKey;
  // A new query starts at the best match again.
  const queryKey = `${tokenKey}:${token?.query}`;
  const selected =
    selection.key === queryKey
      ? Math.min(selection.index, items.length - 1)
      : 0;

  useEffect(() => {
    if (tokenKey === null) setDismissed(null);
  }, [tokenKey]);

  const nextCursorRef = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the cursor can only move once the new draft is in the box
  useLayoutEffect(() => {
    if (nextCursorRef.current === null) return;
    inputRef.current?.setSelectionRange(
      nextCursorRef.current,
      nextCursorRef.current,
    );
    nextCursorRef.current = null;
  }, [draft]);

  const accept = (item: PiSuggestion) => {
    if (!token || stale) return;
    const next = acceptSuggestion(draft, token, item);
    // An accepted model is complete; its list would only stay in the way.
    if (token.kind === "model") setDismissed(tokenKey);
    nextCursorRef.current = next.cursor;
    setDraft(next.draft);
    setCursor(next.cursor);
  };

  const wasVisibleRef = useRef(false);
  useEffect(() => {
    const appeared = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!visible || overlayOpen) return;
    // A closed overlay leaves the focus on the page; elsewhere it stays put.
    if (appeared || document.activeElement === document.body) {
      inputRef.current?.focus();
    }
  }, [visible, overlayOpen, inputRef]);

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

  const onPaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const images = pastedImages(event.clipboardData);
    if (images.length === 0) return;
    event.preventDefault();
    setError(null);
    try {
      const paths = await savePastedImages(images);
      // Read only now: the text can have changed while the images were saved.
      const input = inputRef.current;
      if (!input) return;
      const next = insertAtSelection(
        input.value,
        input.selectionStart,
        input.selectionEnd,
        paths.join(" "),
      );
      nextCursorRef.current = next.cursor;
      setDraft(next.draft);
      setCursor(next.cursor);
    } catch (e) {
      setError(`Could not paste the image: ${errorText(e)}`);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      const item = items[selected];
      const complete =
        token.kind === "command" && item.label === `/${token.query}`;
      const listAction = suggestionKeyAction(event.nativeEvent, complete);
      if (listAction) {
        event.preventDefault();
        if (listAction === "accept") accept(item);
        else if (listAction === "close") setDismissed(tokenKey);
        else {
          const step = listAction === "next" ? 1 : -1;
          const index = (selected + step + items.length) % items.length;
          setSelection({ key: queryKey, index });
        }
        return;
      }
    }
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
      <div className="relative flex items-end gap-2">
        {open && (
          <PiSuggestionList
            id={listId}
            items={items}
            selected={selected}
            onAccept={accept}
          />
        )}
        <Textarea
          ref={inputRef}
          rows={1}
          aria-label="Prompt"
          aria-autocomplete="list"
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? `${listId}-${selected}` : undefined}
          placeholder={running ? "Steer Pi, or press Escape to stop" : "Ask Pi"}
          className="max-h-48 min-h-8 rounded-lg px-3 py-1.5 text-sm"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setCursor(event.target.selectionStart);
          }}
          onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          onPaste={(event) => void onPaste(event)}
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
