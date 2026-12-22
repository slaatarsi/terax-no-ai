import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { toast } from "sonner";
import { parseBuiltinCommand, runBuiltinCommand } from "./builtinCommands";
import { PiClient, type PiSpawnConfig } from "./client";
import {
  initialConversation,
  type PiConversation,
  type PiConversationEvent,
  reduceConversation,
} from "./conversation";
import {
  createDialogTracker,
  type PiDialogAnswer,
  type PiDialogTracker,
} from "./dialogs";
import { createEventBatcher } from "./eventBatcher";
import type { PiRecord } from "./protocol";
import {
  errorText,
  type PiRequest,
  type PiStopResult,
  promptCommand,
  resumableSessionId,
  stopRun,
} from "./view";

export type PiSessionView = {
  conversation: PiConversation;
  startError: string | null;
};

type Action =
  | { type: "reset" }
  | { type: "events"; events: PiConversationEvent[] }
  | { type: "start_failed"; error: string };

export const initialSession: PiSessionView = {
  conversation: initialConversation,
  startError: null,
};

export function reduceSession(
  state: PiSessionView,
  action: Action,
): PiSessionView {
  switch (action.type) {
    case "reset":
      return initialSession;
    case "events":
      return {
        ...state,
        conversation: action.events.reduce(
          reduceConversation,
          state.conversation,
        ),
      };
    case "start_failed":
      // An exit also rejects the startup requests, and explains more.
      return state.conversation.status === "exited"
        ? state
        : { ...state, startError: action.error };
  }
}

function changesStats(event: PiRecord): boolean {
  return (
    (event.type === "message_end" && event.message.role === "assistant") ||
    event.type === "compaction_end" ||
    (event.type === "response" &&
      event.success &&
      (event.command === "new_session" || event.command === "set_model"))
  );
}

/** Starts Pi with the first `config` it gets; later values are ignored. */
export function usePiSession(config: PiSpawnConfig) {
  const [spawn, setSpawn] = useState(config);
  const [state, dispatch] = useReducer(reduceSession, initialSession);
  const clientRef = useRef<PiClient | null>(null);
  const dialogsRef = useRef<PiDialogTracker | null>(null);

  useEffect(() => {
    let live = true;
    dispatch({ type: "reset" });
    const batcher = createEventBatcher((events) =>
      dispatch({ type: "events", events }),
    );
    const client = new PiClient({
      onEvent: (event) => {
        dialogs.onEvent(event);
        batcher.push(event);
        if (changesStats(event)) readStats();
      },
      onExit: (info) => {
        dialogs.dispose();
        batcher.push({ type: "client_exit", ...info });
      },
    });
    const dialogs = createDialogTracker(
      (response) => {
        client.respondToUi(response).catch((e) =>
          toast.error("Pi did not get your answer", {
            description: errorText(e),
          }),
        );
      },
      (id) => batcher.push({ type: "client_dialog_closed", id }),
    );
    const readStats = () => {
      // Only informative, and a closed session rejects it.
      client.request({ type: "get_session_stats" }).catch(() => undefined);
    };
    clientRef.current = client;
    dialogsRef.current = dialogs;
    const start = async () => {
      await client.start(spawn);
      // Messages first: the state response ends "starting", which would
      // otherwise show a resumed session as empty for a moment.
      if (spawn.sessionId) await client.request({ type: "get_messages" });
      await client.request({ type: "get_state" });
      readStats();
    };
    start().catch((e) => {
      if (live) dispatch({ type: "start_failed", error: errorText(e) });
    });
    return () => {
      live = false;
      clientRef.current = null;
      dialogsRef.current = null;
      dialogs.dispose();
      batcher.dispose();
      client.close();
    };
  }, [spawn]);

  const request = useCallback<PiRequest>((command) => {
    const client = clientRef.current;
    return client
      ? client.request(command)
      : Promise.reject(new Error("Pi is not running"));
  }, []);

  const { status } = state.conversation;
  const send = async (text: string): Promise<void> => {
    const builtin = parseBuiltinCommand(text);
    if (builtin) return runBuiltinCommand(builtin, request, status);
    const command = promptCommand(text, status);
    if (command) await request(command);
  };
  const stop = (onAbortError: (error: string) => void): Promise<PiStopResult> =>
    stopRun(request, onAbortError);
  const restart = () =>
    setSpawn({
      ...spawn,
      sessionId: resumableSessionId(state.conversation, spawn.sessionId),
    });

  const answer = (id: string, value: PiDialogAnswer) =>
    dialogsRef.current?.answer(id, value);

  return { ...state, request, send, stop, restart, answer };
}
