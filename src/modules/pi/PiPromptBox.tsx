import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  ArrowUp02Icon,
  ImageAdd01Icon,
  SlashIcon,
  StopIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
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
  hasImagePath,
  insertAtSelection,
  pastedImages,
  removeImagePath,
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
import { PiAttachments, type PiImage } from "./PiAttachments";
import { CONVERSATION_COLUMN } from "./PiMessage";
import { PiSuggestionList } from "./PiSuggestionList";

type Props = {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  status: PiConversation["status"];
  placeholder: string;
  /** Sits on the upper edge of the box. */
  above: ReactNode;
  /** At the left below the text. */
  toolbar: ReactNode;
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
  placeholder,
  above,
  toolbar,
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

  const fileRef = useRef<HTMLInputElement>(null);
  /** Added here since the last send; the draft decides which are attached. */
  const [images, setImages] = useState<PiImage[]>([]);
  const [saves, setSaves] = useState(0);
  const saving = saves > 0;
  const attached = images.filter(({ path }) => hasImagePath(draft, path));

  const sendId = useId();
  const steerId = useId();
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
    if (!canSend || saving) return;
    setDraft("");
    setImages([]);
    setError(null);
    try {
      await onSend(draft);
    } catch (e) {
      setDraft((current) => restoreDraft([draft], current));
      setImages((current) => [...attached, ...current]);
      setError(errorText(e));
    }
  };

  const stop = async () => {
    setError(null);
    const result = await onStop(setError);
    setDraft((current) => restoreDraft(result.restored, current));
    if (result.error) setError(result.error);
  };

  const addImages = async (files: File[]) => {
    setError(null);
    setSaves((count) => count + 1);
    try {
      const paths = await savePastedImages(files);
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
      setImages((current) => [
        ...current,
        ...paths.map((path, index) => ({ path, file: files[index] })),
      ]);
    } catch (e) {
      setError(`Could not add the image: ${errorText(e)}`);
    } finally {
      setSaves((count) => count - 1);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = pastedImages(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    void addImages(files);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    // Otherwise choosing the same file again would not be a change.
    event.target.value = "";
    inputRef.current?.focus();
    if (files.length > 0) void addImages(files);
  };

  const removeImage = (path: string) => {
    const before = draft.slice(0, inputRef.current?.selectionStart);
    const next = removeImagePath(before, path).length;
    nextCursorRef.current = next;
    setDraft(removeImagePath(draft, path));
    setCursor(next);
    inputRef.current?.focus();
  };

  const startCommand = () => {
    nextCursorRef.current = 1;
    setDraft("/");
    setCursor(1);
    inputRef.current?.focus();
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

  const focusText = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as Element;
    // The menus render elsewhere, but their events still arrive here.
    if (!event.currentTarget.contains(target)) return;
    if (target.closest("button, textarea, [role=alert]")) return;
    event.preventDefault();
    inputRef.current?.focus();
  };

  return (
    <div className={cn(CONVERSATION_COLUMN, "shrink-0 pt-1 pb-3")}>
      {/* Outside, so that the suggestions cover it and stay next to the text. */}
      {above}
      <div className="relative">
        {open && (
          <PiSuggestionList
            id={listId}
            items={items}
            selected={selected}
            onAccept={accept}
          />
        )}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: only a larger target for the pointer; the text field itself takes the keyboard */}
        <div
          className="cursor-text rounded-[12px] border border-pi-border-strong bg-pi-surface transition-[border-color,box-shadow] duration-(--dur-fast) has-[textarea:focus]:border-ring has-[textarea:focus]:ring-2 has-[textarea:focus]:ring-ring/50"
          onMouseDown={focusText}
        >
          {error && (
            <p
              role="alert"
              className="max-h-32 overflow-auto px-3 pt-2 text-xs text-destructive select-text [overflow-wrap:anywhere]"
            >
              {error}
            </p>
          )}
          <PiAttachments
            images={attached}
            saving={saving}
            onRemove={removeImage}
          />
          <Textarea
            ref={inputRef}
            rows={1}
            aria-label="Prompt"
            aria-autocomplete="list"
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open ? `${listId}-${selected}` : undefined}
            placeholder={placeholder}
            className="max-h-48 min-h-0 rounded-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-sm focus-visible:ring-0 md:text-sm"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setCursor(event.target.selectionStart);
            }}
            onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
          <div className="flex items-center gap-2 p-1.5 text-xs text-pi-secondary">
            <div className="flex shrink-0 items-center">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={onPick}
              />
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Add images"
                title="Add images"
                onClick={() => fileRef.current?.click()}
              >
                <HugeiconsIcon icon={ImageAdd01Icon} />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Commands"
                title={
                  draft === "" ? "Commands" : "Commands only start a message"
                }
                // The title explains why, so it must show on hover.
                className="disabled:pointer-events-auto"
                disabled={draft !== ""}
                onClick={startCommand}
              >
                <HugeiconsIcon icon={SlashIcon} />
              </Button>
            </div>
            {/* Long names give way before the buttons do. */}
            <div className="mr-auto min-w-0 [&_button]:shrink">{toolbar}</div>
            {running && (
              <>
                <span id={steerId} className="sr-only">
                  to steer the current run
                </span>
                <span className="shrink-0 text-pi-muted">
                  Esc
                  <span className="hidden @min-[480px]:inline"> to stop</span>
                </span>
                <Button
                  size="icon-sm"
                  variant="destructive"
                  aria-label="Stop Pi"
                  title="Stop Pi (Escape)"
                  onClick={() => void stop()}
                >
                  <HugeiconsIcon icon={StopIcon} />
                </Button>
              </>
            )}
            <Button
              size="icon-sm"
              id={sendId}
              aria-label="Send prompt"
              aria-labelledby={running ? `${sendId} ${steerId}` : undefined}
              title={
                running ? "Send prompt to steer the current run" : "Send prompt"
              }
              disabled={!canSend || saving}
              onClick={() => void send()}
            >
              <HugeiconsIcon icon={ArrowUp02Icon} />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
