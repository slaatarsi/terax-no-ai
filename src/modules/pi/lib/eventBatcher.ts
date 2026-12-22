import type { PiConversationEvent } from "./conversation";

const FLUSH_INTERVAL_MS = 32;

export type PiEventBatcher = {
  push: (event: PiConversationEvent) => void;
  dispose: () => void;
};

// A timer, because requestAnimationFrame stops while the window is hidden.
export function createEventBatcher(
  onFlush: (events: PiConversationEvent[]) => void,
): PiEventBatcher {
  let queue: PiConversationEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const flush = () => {
    cancel();
    const events = queue;
    queue = [];
    onFlush(events);
  };

  return {
    push(event) {
      queue.push(event);
      if (event.type === "client_exit") flush();
      else timer ??= setTimeout(flush, FLUSH_INTERVAL_MS);
    },
    dispose() {
      cancel();
      queue = [];
    },
  };
}
