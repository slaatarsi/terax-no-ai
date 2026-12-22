export type PiTextContent = { type: "text"; text: string };
export type PiImageContent = { type: "image"; data: string; mimeType: string };

export type PiAssistantContent =
  | PiTextContent
  | { type: "thinking"; thinking: string }
  | { type: "toolCall"; id: string; name: string; arguments: unknown };

export type PiToolResult = {
  content?: (PiTextContent | PiImageContent)[];
  details?: unknown;
};

export type PiUserMessage = {
  role: "user";
  content: string | (PiTextContent | PiImageContent)[];
};

export type PiAssistantMessage = {
  role: "assistant";
  content: PiAssistantContent[];
  stopReason: string;
  errorMessage?: string;
};

export type PiToolResultMessage = {
  role: "toolResult";
  toolCallId: string;
  toolName: string;
  content: (PiTextContent | PiImageContent)[];
  details?: unknown;
  isError: boolean;
};

export type PiMessage =
  | PiUserMessage
  | PiAssistantMessage
  | PiToolResultMessage
  | { role: "compactionSummary"; summary: string }
  | { role: "system" | "bashExecution" | "custom" | "branchSummary" };

export type PiAssistantDelta =
  | { type: "text_start" | "thinking_start"; contentIndex: number }
  | {
      type: "text_delta" | "thinking_delta" | "toolcall_delta";
      contentIndex: number;
      delta: string;
    }
  | {
      type: "text_end" | "thinking_end";
      contentIndex: number;
      content: string;
    }
  | {
      type: "toolcall_start";
      contentIndex: number;
      id: string;
      toolName: string;
    }
  | {
      type: "toolcall_end";
      contentIndex: number;
      toolCall: Extract<PiAssistantContent, { type: "toolCall" }>;
    };

export type PiSessionState = {
  model?: { id: string; name?: string };
  thinkingLevel: string;
  isStreaming: boolean;
  sessionId: string;
  sessionName?: string;
};

export type PiDialogRequest = {
  type: "extension_ui_request";
  id: string;
  timeout?: number;
} & (
  | { method: "select"; title: string; options: string[] }
  | { method: "confirm"; title: string; message: string }
  | { method: "input"; title: string; placeholder?: string }
  | { method: "editor"; title: string; prefill?: string }
);

export type PiNotifyLevel = "info" | "warning" | "error";
export type PiWidgetPlacement = "aboveEditor" | "belowEditor";

export type PiUiRequest =
  | PiDialogRequest
  | ({ type: "extension_ui_request"; id: string } & (
      | { method: "notify"; message: string; notifyType?: PiNotifyLevel }
      | { method: "setStatus"; statusKey: string; statusText?: string }
      | {
          method: "setWidget";
          widgetKey: string;
          widgetLines?: string[];
          widgetPlacement?: PiWidgetPlacement;
        }
      | { method: "setTitle"; title: string }
      | { method: "set_editor_text"; text: string }
    ));

export type PiUiResponse = { id: string } & (
  | { value: string }
  | { confirmed: boolean }
  | { cancelled: true }
);

export type PiResponse = {
  type: "response";
  id?: string;
  command: string;
  success: boolean;
  data?: unknown;
  error?: string;
};

type RetryScheduled = {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  errorMessage: string;
};

/** Records this client uses. Pi sends other types too; they must be ignored. */
export type PiRecord =
  | PiResponse
  | PiUiRequest
  | { type: "agent_start" }
  | { type: "agent_settled"; aborted: boolean }
  | { type: "message_start" | "message_end"; message: PiMessage }
  | { type: "message_update"; assistantMessageEvent: PiAssistantDelta }
  | {
      type: "tool_execution_start";
      toolCallId: string;
      toolName: string;
      args: unknown;
    }
  | {
      type: "tool_execution_update";
      toolCallId: string;
      toolName: string;
      args: unknown;
      partialResult: PiToolResult;
    }
  | {
      type: "tool_execution_end";
      toolCallId: string;
      toolName: string;
      result: PiToolResult;
      isError: boolean;
      durationMs?: number;
    }
  | { type: "queue_update"; steering: string[]; followUp: string[] }
  | { type: "session_info_changed"; name?: string }
  | { type: "thinking_level_changed"; level: string }
  | { type: "compaction_start" }
  | {
      type: "compaction_end";
      result?: { summary: string };
      aborted: boolean;
      errorMessage?: string;
    }
  | ({ type: "auto_retry_start" } & RetryScheduled)
  | { type: "auto_retry_end"; success: boolean; finalError?: string }
  | ({ type: "summarization_retry_scheduled" } & RetryScheduled)
  | { type: "summarization_retry_finished" }
  | { type: "extension_error"; extensionPath: string; error: string };

export type PiExitInfo = { code: number | null; stderrTail: string };

export type PiCommand =
  | {
      type: "prompt";
      message: string;
      streamingBehavior?: "steer" | "followUp";
    }
  | { type: "abort" }
  | { type: "clear_queue" }
  | { type: "get_state" }
  | { type: "get_messages" };

export type PiResponseData = {
  prompt: { disposition: "started" | "queued" | "handled" };
  abort: undefined;
  clear_queue: { steering: string[]; followUp: string[] };
  get_state: PiSessionState;
  get_messages: { messages: PiMessage[] };
};
