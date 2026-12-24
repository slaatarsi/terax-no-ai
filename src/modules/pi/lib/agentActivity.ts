import { toolTarget } from "./activity";
import type {
  PiAssistantItem,
  PiConversation,
  PiToolRun,
} from "./conversation";
import { toolOperation } from "./toolDetails";

export type PiAgentActivity = {
  /** Pi waits for the user instead of working. */
  question: boolean;
  text: string;
  /** Null where the text already says it all. */
  detail: string | null;
  /** For screen readers: only what kind of work it is. */
  announcement: string;
};

/** What Pi does right now; null if there is nothing to say about it. */
export function agentActivity(
  conversation: PiConversation,
  stopping: boolean,
): PiAgentActivity | null {
  const { status, dialogs, items, tools } = conversation;
  if (status === "starting" || status === "exited") return null;
  if (dialogs.length > 0) {
    return { ...simple("Waiting for your answer"), question: true };
  }
  const running = status === "running";
  if (running && stopping) return simple("Stopping");

  let answer: PiAssistantItem | undefined;
  let retry: string | undefined;
  const runs: PiToolRun[] = [];
  // Backwards through the newest block only: a prompt starts it.
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index];
    if (item.kind === "user") break;
    if (item.kind === "notice" && item.status === "active") {
      if (item.notice === "compaction") {
        return simple("Compacting the conversation");
      }
      if (item.notice === "retry") retry ??= item.text;
    }
    if (item.kind !== "assistant") continue;
    answer ??= item;
    runs.unshift(
      ...item.blocks.flatMap((block) => {
        const run = block.type === "toolCall" ? tools[block.id] : undefined;
        return run?.running ? [run] : [];
      }),
    );
  }
  if (retry !== undefined)
    return { ...simple(retry), announcement: "Retrying" };
  if (!running) return null;

  if (runs.length > 0) {
    const [{ name, args }] = runs;
    return {
      question: false,
      text: `${toolOperation(name)} ${toolTarget(name, args)}`.trim(),
      detail: runs.length > 1 ? `Running, +${runs.length - 1} more` : "Running",
      announcement: name === "bash" ? "Running a command" : "Running a tool",
    };
  }
  const block = answer?.blocks[answer.blocks.length - 1];
  if (block?.type === "toolCall") {
    const mayStart = answer?.streaming || answer?.stopReason === "toolUse";
    if (mayStart && !tools[block.id]) {
      return {
        ...simple(`Preparing ${block.name}`),
        announcement: "Preparing a tool",
      };
    }
  } else if (block && answer?.streaming) {
    return simple(block.type === "thinking" ? "Thinking" : "Writing");
  }
  return simple("Working");
}

function simple(text: string): PiAgentActivity {
  return { question: false, text, detail: null, announcement: text };
}
