import type { PiRecord, PiUiResponse } from "./protocol";

const SCREEN_KEY = "terax:screen";
const REQUEST_TITLE = /^terax:screen:(\d+)$/;

type ScreenEvent =
  | { id: number; type: "open" }
  | { id: number; type: "close" }
  | { id: number; type: "data"; data: string };

type ScreenMessage =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "close" };

/** One custom screen of an extension; the object stays the same while open. */
export type PiScreen = {
  id: number;
  /** One view subscribes once: it gets the output so far, then the rest. */
  subscribe: (write: (data: string) => void) => () => void;
  input: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  /** Hides the screen at once, whether or not the extension reacts. */
  close: () => void;
};

type OpenScreen = {
  view: PiScreen;
  hidden: boolean;
  /** Pi's pending request, which carries the next answer. */
  requestId: string | null;
  waiting: ScreenMessage[];
  /** Null once a view has subscribed. */
  early: string[] | null;
  write: ((data: string) => void) | null;
};

export type PiScreenTracker = {
  /** True for a screen record, which nothing else may handle. */
  onEvent: (event: PiRecord) => boolean;
  /** Call before `new_session` is sent: its answer clears the screens open now. */
  beforeNewSession: () => void;
  clear: () => void;
};

function parseScreenEvent(lines: unknown): ScreenEvent | null {
  let event: unknown;
  try {
    event = JSON.parse((lines as string[])[0]);
  } catch {
    return null;
  }
  if (typeof event !== "object" || event === null) return null;
  const { id, type, data } = event as Record<string, unknown>;
  if (typeof id !== "number") return null;
  if (type === "open" || type === "close") return { id, type };
  return type === "data" && typeof data === "string"
    ? { id, type, data }
    : null;
}

/** Keeps extension screens and their output out of the conversation. */
export function createScreenTracker(
  send: (response: PiUiResponse) => void,
  onChange: (screens: PiScreen[]) => void,
): PiScreenTracker {
  const open = new Map<number, OpenScreen>();
  let beforeNew: number[] = [];

  const changed = () =>
    onChange(
      [...open.values()].filter(({ hidden }) => !hidden).map((s) => s.view),
    );
  const remove = (ids: number[]) => {
    if (ids.filter((id) => open.delete(id)).length > 0) changed();
  };
  const flush = (screen: OpenScreen) => {
    if (screen.requestId === null || screen.waiting.length === 0) return;
    const response = {
      id: screen.requestId,
      value: JSON.stringify(screen.waiting),
    };
    screen.requestId = null;
    screen.waiting = [];
    send(response);
  };

  const add = (id: number) => {
    const post = (message: ScreenMessage) => {
      // The view can still report something after its screen is gone.
      if (open.get(id) !== screen || screen.hidden) return;
      if (message.type === "resize") {
        screen.waiting = screen.waiting.filter((m) => m.type !== "resize");
      }
      screen.waiting.push(message);
      flush(screen);
    };
    const screen: OpenScreen = {
      view: {
        id,
        subscribe(write) {
          screen.write = write;
          for (const data of screen.early ?? []) write(data);
          screen.early = null;
          return () => {
            if (screen.write === write) screen.write = null;
          };
        },
        input: (data) => post({ type: "input", data }),
        resize: (cols, rows) => post({ type: "resize", cols, rows }),
        close() {
          if (open.get(id) !== screen || screen.hidden) return;
          post({ type: "close" });
          screen.hidden = true;
          screen.early = null;
          changed();
        },
      },
      hidden: false,
      requestId: null,
      waiting: [],
      early: [],
      write: null,
    };
    open.set(id, screen);
    changed();
  };

  const onScreenEvent = (event: ScreenEvent) => {
    const screen = open.get(event.id);
    if (event.type === "open") {
      if (!screen) add(event.id);
    } else if (event.type === "close") {
      remove([event.id]);
    } else if (screen?.write) {
      screen.write(event.data);
    } else {
      screen?.early?.push(event.data);
    }
  };

  return {
    onEvent(event) {
      if (event.type === "response") {
        if (event.command === "new_session") {
          const data = event.data as { cancelled: boolean } | undefined;
          if (event.success && !data?.cancelled) remove(beforeNew);
          beforeNew = [];
        }
        return false;
      }
      if (event.type !== "extension_ui_request") return false;
      if (event.method === "setWidget" && event.widgetKey === SCREEN_KEY) {
        const screenEvent = parseScreenEvent(event.widgetLines);
        if (screenEvent) onScreenEvent(screenEvent);
        return true;
      }
      const match =
        event.method === "input" ? REQUEST_TITLE.exec(event.title) : null;
      if (!match) return false;
      const screen = open.get(Number(match[1]));
      if (screen) {
        screen.requestId = event.id;
        flush(screen);
      }
      return true;
    },
    beforeNewSession() {
      // The new session can open screens before Pi answers; those stay.
      beforeNew = [...open.keys()];
    },
    clear: () => remove([...open.keys()]),
  };
}
