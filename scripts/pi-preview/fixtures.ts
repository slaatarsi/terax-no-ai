import {
  initialConversation,
  type PiConversation,
  type PiConversationEvent,
  reduceConversation,
} from "@/modules/pi/lib/conversation";
import { MCP_KEY } from "@/modules/pi/lib/mcpServers";
import { MODELS_KEY } from "@/modules/pi/lib/modelOptions";
import type {
  PiAssistantContent,
  PiAssistantMessage,
  PiDialogRequest,
  PiToolResult,
} from "@/modules/pi/lib/protocol";
import { SEQUENCE_KEY } from "@/modules/pi/lib/sequence";
import { STARTUP_KEY } from "@/modules/pi/lib/startup";
import { SUBAGENTS_KEY } from "@/modules/pi/lib/subagents";

export const HOME = "C:/Users/dev";
export const CWD = `${HOME}/projects/terax`;

type Events = PiConversationEvent[];

/** The reducer builds every fixture, so each one is a state the app can reach. */
const replay = (...parts: Events[]): PiConversation =>
  parts.flat().reduce(reduceConversation, initialConversation);

const widget = (widgetKey: string, value: unknown): Events => [
  {
    type: "extension_ui_request",
    id: widgetKey,
    method: "setWidget",
    widgetKey,
    widgetLines: [JSON.stringify(value)],
  },
];

const statusText = (statusKey: string, text: string): Events => [
  {
    type: "extension_ui_request",
    id: statusKey,
    method: "setStatus",
    statusKey,
    statusText: text,
  },
];

const response = (command: string, data: unknown): Events => [
  { type: "response", command, success: true, data },
];

const OPUS = { provider: "anthropic", id: "claude-opus", name: "Claude Opus" };
const HAIKU = {
  provider: "anthropic",
  id: "claude-haiku",
  name: "Claude Haiku",
};

const session: Events = [
  ...response("get_state", {
    model: OPUS,
    thinkingLevel: "medium",
    isStreaming: false,
    sessionId: "preview",
  }),
  ...response("get_commands", {
    commands: [
      { name: "mcp-adapter", description: "MCP servers", source: "extension" },
      { name: "implement", description: "Implement a spec", source: "prompt" },
      { name: "skill:review", description: "Review code", source: "skill" },
    ],
  }),
  ...widget(MODELS_KEY, {
    models: [
      { ...OPUS, scoped: true, defaultLevel: "medium" },
      { ...HAIKU, scoped: true, defaultLevel: null },
    ],
    defaultModel: "anthropic/claude-opus",
    defaultLevel: "medium",
  }),
];

const RUN: Events = [{ type: "agent_start" }];

const user = (text: string): Events => [
  { type: "message_end", message: { role: "user", content: text } },
];

const assistant = (
  content: PiAssistantContent[],
  end: Partial<PiAssistantMessage> = {},
): Events => [
  {
    type: "message_end",
    message: {
      role: "assistant",
      model: OPUS.id,
      content,
      stopReason: "stop",
      ...end,
    },
  },
];

const say = (text: string) => assistant([{ type: "text", text }]);

const thinking = (text: string): PiAssistantContent => ({
  type: "thinking",
  thinking: text,
});

const output = (text: string): PiToolResult => ({
  content: [{ type: "text", text }],
});

type Call = {
  id: string;
  name: string;
  args: unknown;
  /** Left out while the call runs. */
  result?: PiToolResult;
  partial?: PiToolResult;
  isError?: boolean;
};

/** One assistant message that calls tools, and what became of the calls. */
const work = (calls: Call[], before: PiAssistantContent[] = []): Events => [
  ...assistant(
    [
      ...before,
      ...calls.map(
        ({ id, name, args }): PiAssistantContent => ({
          type: "toolCall",
          id,
          name,
          arguments: args,
        }),
      ),
    ],
    { stopReason: "toolUse" },
  ),
  ...calls.flatMap(
    ({ id, name, args, result, partial, isError = false }): Events => {
      const call = { toolCallId: id, toolName: name };
      return result
        ? [
            {
              type: "tool_execution_end",
              ...call,
              result,
              isError,
              durationMs: 1200,
            },
          ]
        : [
            {
              type: "tool_execution_update",
              ...call,
              args,
              partialResult: partial ?? {},
            },
          ];
    },
  ),
];

const CODE = `import { useEffect, useRef, useState } from "react";

export type Anchor = { id: number; offset: number };

/** Keeps the block the user reads in place while content above it grows. */
export function useScrollAnchor(blocks: { id: number }[]) {
  const scrollerRef = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !anchor) return;
    const element = scroller.querySelector(\`[data-block="\${anchor.id}"]\`);
    if (!(element instanceof HTMLElement)) return;
    scroller.scrollTop = element.offsetTop - anchor.offset;
  }, [anchor, blocks]);

  return { scrollerRef, setAnchor };
}`;

const ANSWER = `## How the view keeps its place

The view follows the end **only while the reader is there**. Once they scroll up, \`useScrollAnchor\` takes over and keeps the *same block* under their eyes.

### What happens on each change

1. The newest block is measured.
2. The offset is compared with the last one.
   - Above the reader: the difference is added.
   - Below the reader: nothing moves.
3. The position is written once per frame.

| Case | Before | After |
| --- | --- | --- |
| Answer grows while reading | Jumps to the end | Stays in place |
| Group opened above | Moves down | Stays in place |
| Prompt sent | Stays | Goes to the end |

> The browser has scroll anchoring of its own, but it is off as soon as a script sets \`scrollTop\`.

See [the documentation on scroll anchoring](https://developer.mozilla.org/docs/Web/CSS/overflow-anchor) for the details.

\`\`\`tsx
${CODE}
\`\`\`

One long line without a break: ${"0123456789abcdef".repeat(12)}`;

// The long answer comes last: only the newest turn is open at first.
const talk: Events = [
  ...user(
    "Does the scroll position hold on a narrow window?\nI often keep the tab beside the editor.",
  ),
  ...say(
    `Yes. The offset is measured from the **top of the block**, so a different line width changes nothing.

- Resize while following: the view stays at the end.
- Resize while reading: the block stays where it is.`,
  ),
  ...user("Why does the conversation jump while I read an older answer?"),
  ...say(ANSWER),
];

// Drawn, so that the picture is legible in a screenshot and needs no file.
const IMAGE = btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200" font-family="sans-serif"><rect width="480" height="200" fill="#2b3a55"/><rect x="24" y="24" width="432" height="32" rx="6" fill="#4d6a9a"/><rect x="24" y="72" width="280" height="104" rx="6" fill="#3a5078"/><rect x="320" y="72" width="136" height="104" rx="6" fill="#3a5078"/><text x="40" y="46" fill="#fff" font-size="16">Result image</text></svg>`,
);

const DIFF = `  12 const scroller = scrollerRef.current;
- 13 if (!scroller) return;
+ 13 if (!scroller || !anchor) return;
+ 14 const element = findBlock(scroller, anchor.id);
  15 scroller.scrollTop = element.offsetTop;`;

const workRun: Events = [
  ...user("Fix the scroll anchor and check that the tests pass."),
  ...work(
    [
      {
        id: "w1",
        name: "read",
        args: { path: "src/modules/pi/lib/scroll.ts" },
        result: output(CODE),
      },
      {
        id: "w2",
        name: "read",
        args: { path: "src/modules/pi/PiConversationView.tsx" },
        result: output(CODE),
      },
      {
        id: "w3",
        name: "bash",
        args: { command: 'rg -n "scrollTop" src/modules/pi' },
        result: output(
          "src/modules/pi/lib/scroll.ts:31:  scroller.scrollTop = top;\nsrc/modules/pi/PiConversationView.tsx:88:    scroller.scrollTop = 0;",
        ),
      },
    ],
    [
      thinking(
        "The view jumps when the block above grows. I should look at how the position is written before I change the anchor.",
      ),
    ],
  ),
  ...say("The position is written before the anchor is known. I will fix that."),
  ...work([
    {
      id: "w4",
      name: "edit",
      args: {
        path: "src/modules/pi/lib/scroll.ts",
        edits: [
          {
            oldText: "if (!scroller) return;",
            newText: "if (!scroller || !anchor) return;",
          },
        ],
      },
      result: { ...output("Edited 1 block"), details: { diff: DIFF } },
    },
    {
      id: "w5",
      name: "write",
      args: {
        path: "src/modules/pi/lib/scroll.test.ts",
        content:
          'it("keeps the anchor", () => {\n  expect(offset(block)).toBe(40);\n});\n',
      },
      result: output("Wrote 3 lines"),
    },
    {
      id: "w6",
      name: "bash",
      args: { command: "pnpm test src/modules/pi && pnpm check-types" },
      result: output(
        " ✓ src/modules/pi/lib/scroll.test.ts (9 tests) 12ms\n\n Test Files  1 passed (1)\n      Tests  9 passed (9)",
      ),
    },
    {
      id: "w7",
      name: "ticket_lookup",
      args: { project: "terax", query: "scroll jump", limit: 3 },
      result: output("TRX-128 Conversation jumps while reading"),
    },
    {
      id: "w8",
      name: "read",
      args: { path: "docs/scroll-after.png" },
      result: {
        content: [{ type: "image", data: IMAGE, mimeType: "image/svg+xml" }],
      },
    },
  ]),
  ...say(
    "The view now keeps its place. `scroll.ts` waits for the anchor, and a new test covers it. All 9 tests pass.",
  ),
];

const running: Events = [
  ...RUN,
  ...user("Run the whole test suite."),
  ...work([
    {
      id: "r1",
      name: "read",
      args: { path: "package.json" },
      result: output('{ "scripts": { "test": "vitest run" } }'),
    },
  ]),
  ...work([
    {
      id: "r2",
      name: "bash",
      args: { command: "pnpm test" },
      partial: output(
        " RUN  v4.1.11 C:/Users/dev/projects/terax\n\n ✓ src/modules/pi/lib/scroll.test.ts (9 tests) 12ms\n ✓ src/modules/pi/lib/view.test.ts (31 tests) 24ms",
      ),
    },
  ]),
];

const failed: Events = [
  ...user("Declare the anchor above the effect."),
  ...assistant(
    [{ type: "text", text: "I will move `anchor` above the effect and" }],
    { stopReason: "aborted" },
  ),
  ...user("Build the app."),
  ...work([
    {
      id: "f1",
      name: "bash",
      args: { command: "pnpm build" },
      result: output(
        "src/modules/pi/lib/scroll.ts(13,7): error TS2304: Cannot find name 'anchor'.\n\nCommand exited with code 2",
      ),
      isError: true,
    },
  ]),
  ...say("The build fails: `anchor` is not defined in `scroll.ts`."),
  ...assistant([], {
    stopReason: "error",
    errorMessage:
      '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
  }),
];

const DIALOGS: PiDialogRequest[] = [
  {
    type: "extension_ui_request",
    id: "d1",
    method: "select",
    title: "Which files should the change cover?",
    options: [
      "Only the scroll helper",
      "The scroll helper and its tests",
      "Everything that sets scrollTop",
    ],
  },
  {
    type: "extension_ui_request",
    id: "d2",
    method: "confirm",
    title: "Delete the old snapshots?",
    message: "This removes 14 files in src/modules/pi/__snapshots__.",
  },
  {
    type: "extension_ui_request",
    id: "d3",
    method: "input",
    title: "Name of the new branch",
    placeholder: "fix/scroll-anchor",
  },
  {
    type: "extension_ui_request",
    id: "d4",
    method: "editor",
    title: "Edit the commit message",
    prefill:
      "fix(pi): keep the scroll position\n\nThe view waits for the anchor before it writes scrollTop.",
  },
];

const question = (method: string): Events => {
  const dialog = DIALOGS.find((request) => request.method === method);
  if (!dialog) console.error(`Unknown dialog "${method}"`);
  return dialog ? [dialog] : [];
};

const status: Events = [
  ...response("get_session_stats", {
    tokens: {
      input: 48_200,
      output: 12_900,
      cacheRead: 1_240_000,
      cacheWrite: 86_000,
    },
    cost: 1.284,
    contextUsage: { tokens: 144_000, contextWindow: 200_000, percent: 72 },
  }),
  ...widget(MCP_KEY, {
    servers: [
      { name: "playwright", status: "connected", toolCount: 23 },
      { name: "openboard", status: "cached", toolCount: 8 },
      { name: "tickets", status: "failed", toolCount: 0 },
      { name: "figma", status: "disabled", toolCount: 0 },
    ],
  }),
  ...statusText("mcp", "MCP: 2/3 servers"),
  ...statusText("account", "acct: perso"),
  ...statusText("0-claude-max", "5h 18% · wk 92%"),
  ...statusText("ponytail", "ponytail: full"),
];

const RETRY: Events = [
  {
    type: "auto_retry_start",
    attempt: 2,
    maxAttempts: 3,
    delayMs: 4000,
    errorMessage: "529 Overloaded",
  },
];

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const sequence = (): Events => [
  ...RUN,
  ...widget(SEQUENCE_KEY, {
    id: "run",
    kind: "specs",
    template: "implement",
    status: "running",
    startedAt: minutesAgo(31),
    steps: [
      {
        id: "01-preview-page",
        path: "@specs/demo/01-preview-page.md",
        status: "completed",
        attempts: 1,
        startedAt: minutesAgo(31),
        endedAt: minutesAgo(19),
        summary: "The page renders every state.",
      },
      {
        id: "02-scroll-anchor",
        path: "@specs/demo/02-scroll-anchor.md",
        status: "failed",
        attempts: 2,
        startedAt: minutesAgo(19),
        endedAt: minutesAgo(7),
        reason: "Validation failed",
        check: {
          command: "pnpm test",
          output: "FAIL src/modules/pi/lib/scroll.test.ts\n1 failed, 8 passed",
        },
      },
      {
        id: "03-prompt-box",
        path: "@specs/demo/03-prompt-box.md",
        status: "running",
        attempts: 1,
        startedAt: minutesAgo(7),
      },
      {
        id: "04-footer",
        path: "@specs/demo/04-footer.md",
        status: "pending",
        attempts: 0,
      },
    ],
  }),
  ...user("Implement @specs/demo/03-prompt-box.md"),
  ...say("I read the spec and start with the prompt box."),
];

const lanes = (): Events => [
  ...user("Split the work into lanes."),
  ...widget(SEQUENCE_KEY, {
    id: "lanes",
    kind: "lanes",
    template: "implement",
    status: "running",
    startedAt: minutesAgo(24),
    steps: [
      {
        id: "feat/search-index",
        status: "published",
        startedAt: minutesAgo(24),
        endedAt: minutesAgo(3),
        prUrl: "https://example.com/pull/12",
      },
      {
        id: "feat/search-results-page",
        status: "running",
        startedAt: minutesAgo(24),
        progress: { done: 1, total: 4, current: "02-result-row" },
      },
      {
        id: "fix/slow-query",
        status: "failed",
        startedAt: minutesAgo(24),
        endedAt: minutesAgo(9),
        reason: "Validation failed: pnpm test",
      },
      { id: "chore/docs", status: "pending" },
    ],
  }),
];

const longSequence = (): Events =>
  widget(SEQUENCE_KEY, {
    id: "long",
    kind: "specs",
    template: "implement",
    status: "paused",
    startedAt: minutesAgo(90),
    steps: Array.from({ length: 20 }, (_, n) => ({
      id: `${String(n + 1).padStart(2, "0")}-spec`,
      status: n < 13 ? "completed" : n === 13 ? "paused" : "pending",
      attempts: n < 14 ? 1 : 0,
      startedAt: minutesAgo(90 - n * 5),
      endedAt: minutesAgo(85 - n * 5),
    })),
  });

const subagents = (): Events => {
  const secondsAgo = (seconds: number) => Date.now() - seconds * 1000;
  const step = (id: string, fields: object) => ({ id, kind: "step", ...fields });
  const snapshot = {
    version: 1,
    omitted: { runs: 0, children: 0 },
    runs: [
      {
        id: "w",
        kind: "workflow",
        label: "scout, reviewer",
        state: "running",
        startedAt: secondsAgo(130),
        children: [
          step("map", {
            label: "Map the terminal code",
            state: "complete",
            startedAt: secondsAgo(130),
            endedAt: secondsAgo(62),
            activity: { toolCount: 14 },
            model: "anthropic/claude-haiku-5-5",
          }),
          step("review", {
            label: "reviewer",
            state: "running",
            startedAt: secondsAgo(61),
            progressText:
              "Checking that every caller of the scroll helper restores its anchor after a resize",
            activity: { toolCount: 6 },
            model: "openai-codex/gpt-6.2-sol",
          }),
          step("fix", { label: "Apply the fixes", state: "queued" }),
        ],
      },
      {
        id: "a",
        kind: "subagent",
        label: "worker",
        state: "running",
        startedAt: secondsAgo(18),
        children: [
          step("step:0", {
            label: "worker",
            state: "running",
            startedAt: secondsAgo(18),
            activity: { currentTool: "bash", toolCount: 1 },
            model: "openai-codex/gpt-6.2-sol",
            children: [
              {
                id: "n",
                kind: "subagent",
                label: "scout",
                state: "running",
                startedAt: secondsAgo(7),
                activity: { state: "needs_attention" },
              },
            ],
          }),
        ],
      },
      {
        id: "f",
        kind: "subagent",
        label: "tester",
        state: "failed",
        startedAt: secondsAgo(12),
        endedAt: secondsAgo(4),
      },
    ],
  };
  return [
    {
      type: "extension_ui_request",
      id: SUBAGENTS_KEY,
      method: "setWidget",
      widgetKey: SUBAGENTS_KEY,
      widgetLines: [`PI_SUBAGENT_ASYNC_JSON:${JSON.stringify(snapshot)}`],
    },
  ];
};

const history = (count: number): Events =>
  Array.from({ length: count }, (_, index) => {
    const id = `h${index + 1}`;
    return [
      ...user(`Question ${index + 1}: what does this module do?`),
      ...work([
        {
          id,
          name: "read",
          args: { path: `src/modules/demo/part${index + 1}.ts` },
          result: output("export const value = 1;"),
        },
      ]),
      ...say(
        `Part ${index + 1} holds **one value** and exports it:\n\n- It has no state.\n- \`value\` is read once.`,
      ),
    ];
  }).flat();

/** 200 characters without a place to break. */
export const LONG_BRANCH = `feat/${"longbranchname".repeat(14)}`.slice(0, 200);

const columns = Array.from({ length: 12 }, (_, index) => index + 1);
const row = (cells: string[]) => `| ${cells.join(" | ")} |`;

/** Everything that could push the pane wider than it is. */
const WIDE = `## A heading with ${"Donaudampfschifffahrt".repeat(8)}

A word without spaces: ${"x".repeat(400)}

- A list with \`${"inline/code/path/".repeat(12)}\`

${row(columns.map((column) => `Column ${column}`))}
${row(columns.map(() => "---"))}
${row(columns.map((column) => `a value in ${column}`))}

مرحبا، هذا نص من اليمين إلى اليسار مع كلمة English و\`code\` في الوسط.

Emoji: 👩‍👩‍👧‍👦 🏳️‍🌈 👍🏽 🇲🇦 ${"🎉".repeat(60)}`;

const wide: Events = [
  ...user(`שלום 👋🏽 ${"y".repeat(300)}`),
  ...work([
    {
      id: "wide1",
      name: "bash",
      args: { command: `echo ${"z".repeat(300)}` },
      result: output(`${"error".repeat(80)}`),
      isError: true,
    },
    {
      id: "wide2",
      name: "write",
      args: { path: `src/${"deep/".repeat(40)}file.ts`, content: "x" },
      result: output("Written"),
    },
  ]),
  ...say(WIDE),
];

/** 40 calls in one group; the first returned 5 MB. */
const heavy = (): Events => [
  ...user("Check every module."),
  ...work(
    Array.from({ length: 40 }, (_, index) => ({
      id: `heavy${index}`,
      name: "bash",
      args: { command: `pnpm vitest run part${index + 1}` },
      result: output(
        index === 0 ? "a line of 25 characters.\n".repeat(210_000) : "ok",
      ),
    })),
  ),
  ...say("All modules pass."),
];

/** `dialog` is the method of the dialog in `question`. */
export function fixture(
  state: string,
  dialog: string,
): PiConversation | undefined {
  const build: Record<string, () => PiConversation> = {
    empty: () =>
      replay(
        session,
        widget(STARTUP_KEY, {
          version: "0.80.0",
          models: ["claude-opus", "claude-haiku"],
          context: ["~/.pi/agent/AGENTS.md", "AGENTS.md"],
          extensions: ["pi-mcp-adapter", "pi-sequence"],
        }),
      ),
    talk: () => replay(session, talk),
    work: () => replay(session, workRun),
    running: () => replay(session, running),
    failed: () => replay(session, failed),
    question: () => replay(session, RUN, workRun, question(dialog)),
    queued: () =>
      replay(session, running, [
        {
          type: "queue_update",
          steering: ["Skip the slow integration tests."],
          followUp: ["Then update the changelog.\nKeep it to one line."],
        },
      ]),
    wide: () => replay(session, wide),
    heavy: () => replay(session, heavy()),
    backlog: () =>
      replay(session, running, [
        {
          type: "queue_update",
          steering: Array.from({ length: 30 }, (_, n) => `Queued line ${n + 1}`),
          followUp: [],
        },
      ]),
    compacting: () =>
      replay(session, talk, RUN, [{ type: "compaction_start" }]),
    retrying: () =>
      replay(session, RUN, user("Explain the scroll helper."), RETRY),
    exited: () =>
      replay(session, talk, [
        {
          type: "client_exit",
          code: 1,
          stderrTail:
            "Error: Cannot find module 'pi-sequence'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1420:15)",
        },
      ]),
    sequence: () => replay(session, sequence()),
    lanes: () => replay(session, lanes()),
    "sequence-long": () => replay(session, talk, longSequence()),
    "sequence-subagents": () => replay(session, sequence(), subagents()),
    subagents: () => replay(session, talk, subagents()),
    status: () => replay(session, workRun, status),
    long: () => replay(session, history(300)),
    stream: () => replay(session, history(100), RUN, user("Explain it all.")),
  };
  return build[state]?.();
}

const DELTA_CHARS = 12;
const DELTAS_PER_TICK = 3;

/** A long answer in small deltas; each entry is what arrives between two renders. */
export function streamEvents(): Events[] {
  const text = Array.from(
    { length: 4 },
    (_, index) => `# Part ${index + 1}\n\n${ANSWER}`,
  ).join("\n\n");
  const message = (content: PiAssistantContent[]): PiAssistantMessage => ({
    role: "assistant",
    model: OPUS.id,
    content,
    stopReason: "stop",
  });
  const deltas: Events = [];
  for (let at = 0; at < text.length; at += DELTA_CHARS) {
    deltas.push({
      type: "message_update",
      assistantMessageEvent: {
        type: "text_delta",
        contentIndex: 0,
        delta: text.slice(at, at + DELTA_CHARS),
      },
    });
  }
  const ticks: Events[] = [
    [
      { type: "message_start", message: message([]) },
      {
        type: "message_update",
        assistantMessageEvent: { type: "text_start", contentIndex: 0 },
      },
    ],
  ];
  for (let at = 0; at < deltas.length; at += DELTAS_PER_TICK) {
    ticks.push(deltas.slice(at, at + DELTAS_PER_TICK));
  }
  ticks.push([
    { type: "message_end", message: message([{ type: "text", text }]) },
    { type: "agent_settled", aborted: false },
  ]);
  return ticks;
}
