import { usePreferencesStore } from "@/modules/settings/preferences";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  initialConversation,
  type PiConversation,
  type PiToolRun,
} from "./lib/conversation";
import type { PiScreen } from "./lib/extensionScreens";
import { parseSequence } from "./lib/sequence";
import { PiPane, PiPaneView } from "./PiPane";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));
vi.mock("@/modules/workspace", () => ({ currentWorkspaceEnv: vi.fn() }));
vi.mock("@/modules/markdown/markdown-code", () => ({ MarkdownCode: "code" }));
vi.mock("@/modules/terminal/lib/useTerminalFont", () => ({
  useTerminalFont: () => ({ fontFamily: "", fontSize: 14, fontWeight: "400" }),
}));
vi.mock("@/modules/terminal/ghostty/TerminalScreen", () => ({
  default: () => null,
}));

function render(
  conversation: Partial<PiConversation>,
  startError: string | null = null,
  screens: PiScreen[] = [],
) {
  const html = renderToString(
    <PiPaneView
      conversation={{ ...initialConversation, ...conversation }}
      startError={startError}
      screens={screens}
      profile={null}
      cwd="C:/work/project"
      home={null}
      visible
      onRequest={vi.fn()}
      onSend={vi.fn()}
      onStop={vi.fn()}
      onRestart={vi.fn()}
      onAnswer={vi.fn()}
      onOpenInTerminal={vi.fn()}
      onOpenWorktree={vi.fn()}
      onPickSession={vi.fn()}
    />,
  );
  return html.replace(/<!-- -->/g, "");
}

const bash: PiToolRun = {
  id: "t1",
  name: "bash",
  args: { command: "ls -la" },
  running: false,
  partialResult: null,
  result: null,
  isError: false,
  durationMs: 5,
};

const talk: Partial<PiConversation> = {
  status: "running",
  model: { provider: "p", id: "some", name: "Some Model" },
  thinkingLevel: "medium",
  statusTexts: { ext: "ext ready" },
  tools: { t1: bash },
  items: [
    { kind: "user", id: 1, text: "List the files" },
    {
      kind: "assistant",
      id: 2,
      blocks: [
        { type: "thinking", text: "secret reasoning" },
        { type: "text", text: "Here is **bold** text" },
        { type: "toolCall", id: "t1", name: "bash", args: bash.args },
      ],
      streaming: false,
      stopReason: "toolUse",
      error: null,
    },
  ],
};

it("starts in the starting state with a labelled conversation", () => {
  const html = renderToString(
    <PiPane
      tabId={1}
      spaceId="s1"
      profile="pi-work"
      sessionId={null}
      cwd="C:\work\project"
      visible
      title="Pi"
      home="C:\work"
      onTitle={vi.fn()}
      onOpenFile={vi.fn()}
      onOpenInTerminal={vi.fn()}
      onOpenWorktree={vi.fn()}
      onPickSession={vi.fn()}
    />,
  );
  expect(html).toContain("Starting Pi");
  expect(html).toContain('aria-label="Pi conversation"');
  expect(html).toContain("pi-work");
  expect(html).toContain(">project<");
});

it("shows an empty conversation", () => {
  const html = render({ status: "idle" });
  expect(html).toContain("Ask Pi something");
  expect(html).not.toContain('aria-label="Stop Pi"');
});

it("shows what Pi loaded until the conversation starts", () => {
  const recap: Partial<PiConversation> = {
    status: "idle",
    startup: {
      version: "1.2.3",
      models: [],
      context: ["AGENTS.md"],
      extensions: ["sequence", "beep.ts"],
    },
    startupNotices: ["MCP: ready"],
    commands: [
      { name: "skill:shadcn", source: "skill" },
      { name: "skill:animate", source: "skill" },
      { name: "ship", source: "prompt" },
      { name: "mcp", source: "extension" },
    ],
  };
  const html = render(recap);
  for (const text of [
    "Pi v1.2.3",
    ">AGENTS.md<",
    ">animate, shadcn<",
    ">/ship<",
    ">beep.ts, sequence<",
    "MCP: ready",
    "Ask Pi something",
  ]) {
    expect(html).toContain(text);
  }
  expect(html).not.toContain("Model scope");
  expect(render({ ...recap, items: talk.items })).not.toContain("Pi v1.2.3");
});

it("shows text as Markdown between closed lines for thinking and tools", () => {
  const html = render(talk);
  for (const text of [
    "List the files",
    ">bold<",
    "Thought",
    "Run ls -la",
    'aria-label="Send prompt"',
    'aria-label="Stop Pi"',
    "Model: Some Model",
    "Effort: medium",
    'aria-label="Session details"',
  ])
    expect(html).toContain(text);
  expect(html).not.toContain("secret reasoning");
  expect(html.indexOf("Thought")).toBeLessThan(html.indexOf(">bold<"));
  expect(html.indexOf(">bold<")).toBeLessThan(html.indexOf("Run ls -la"));
});

it("shows running and failed tools", () => {
  const withRun = (patch: Partial<PiToolRun>) =>
    render({ ...talk, tools: { t1: { ...bash, ...patch } } });
  expect(withRun({ running: true })).toContain('aria-label="Running"');
  expect(withRun({ isError: true })).toContain("1 failed");
});

it("shows queued prompts", () => {
  const html = render({
    ...talk,
    steering: ["Also count them"],
    followUp: ["Then sort them"],
  });
  expect(html).toContain('aria-label="Queued prompts"');
  expect(html).toMatch(
    /Steering<.*Also count them.*Follow-up<.*Then sort them/s,
  );
});

it("shows the exit code, the error output and a restart button", () => {
  const html = render({
    ...talk,
    status: "exited",
    exit: { code: 3, stderrTail: "boom" },
  });
  for (const text of [
    "Pi exited (code 3)",
    "boom",
    "Restart",
    "List the files",
  ])
    expect(html).toContain(text);
});

it("shows why Pi could not start", () => {
  const html = render({}, "Profile pi-x not found");
  expect(html).toContain("Pi could not start");
  expect(html).toContain("Profile pi-x not found");
  expect(html).toContain("Restart");
  expect(html).not.toContain("Starting Pi");
});

it("shows only the last line of a failed tool while it is closed", () => {
  const html = render({
    ...talk,
    status: "idle",
    tools: {
      t1: {
        ...bash,
        isError: true,
        result: {
          content: [{ type: "text", text: "ls: cannot open\nno such file" }],
        },
      },
    },
  });
  expect(html).toContain("1 failed");
  expect(html).toContain("no such file");
  expect(html).not.toContain("cannot open");
});

it("sums up finished tools of several turns in one line", () => {
  const turn = (id: number, name: string) => ({
    kind: "assistant" as const,
    id,
    blocks: [
      { type: "toolCall" as const, id: `t${id}`, name, args: { path: "a.ts" } },
    ],
    streaming: false,
    stopReason: "toolUse",
    error: null,
  });
  const run = (id: string, name: string) => ({
    ...bash,
    id,
    name,
    args: { path: "a.ts" },
    result: { content: [{ type: "text" as const, text: "file content" }] },
  });
  const html = render({
    status: "idle",
    items: [turn(1, "read"), turn(2, "edit"), turn(3, "web_search")],
    tools: {
      t1: run("t1", "read"),
      t2: run("t2", "edit"),
      t3: run("t3", "web_search"),
    },
  });
  expect(html).toContain("Read 1 file, changed 1 file, 1 other call");
  expect(html).toContain(">a.ts</button>");
  expect(html).not.toContain("file content");
});

it("shows a stop and a provider error without opening the work", () => {
  const ended = (stopReason: string, error: string) =>
    render({
      status: "idle",
      items: [
        {
          kind: "assistant",
          id: 1,
          blocks: [{ type: "thinking", text: "secret reasoning" }],
          streaming: false,
          stopReason,
          error,
        },
      ],
    });
  expect(ended("aborted", "Request aborted")).toContain(">Stopped<");
  expect(ended("error", "Overloaded")).toContain(">Overloaded<");
  expect(ended("error", "Overloaded")).not.toContain("secret reasoning");
});

it("shows the first of two dialogs", () => {
  const html = render({
    status: "running",
    dialogs: [
      {
        type: "extension_ui_request",
        id: "a",
        method: "select",
        title: "Allow <b>it</b>?",
        options: ["Allow", "Block"],
      },
      {
        type: "extension_ui_request",
        id: "b",
        method: "input",
        title: "Second question",
      },
    ],
  });
  expect(html).toContain('role="dialog"');
  expect(html).toContain("Allow &lt;b&gt;it&lt;/b&gt;?");
  expect(html).toContain("Block");
  expect(html).toContain("1 more");
  expect(html).not.toContain("Second question");
});

it("shows a panel per extension screen, and only the last one", () => {
  const screen = (id: number): PiScreen => ({
    id,
    subscribe: vi.fn(),
    input: vi.fn(),
    resize: vi.fn(),
    close: vi.fn(),
  });
  const panels = (screens: PiScreen[]) =>
    render(talk, null, screens).match(/<div[^>]*"Extension screen"[^>]*>/g);
  expect(panels([])).toBeNull();
  expect(panels([screen(1)])).toHaveLength(1);
  const [first, last] = panels([screen(1), screen(2)]) ?? [];
  expect(first).toContain("invisible");
  expect(last).not.toContain("invisible");

  const html = render(talk, null, [screen(1)]);
  for (const label of ["Close extension screen", "Pi conversation", "Prompt"])
    expect(html).toContain(`aria-label="${label}"`);
  expect(html).toContain('aria-label="Session details"');
});

it("shows widgets above and below the prompt box", () => {
  const html = render({
    status: "idle",
    widgets: {
      low: { lines: ["below 1", "below 2"], placement: "belowEditor" },
      high: { lines: ["above"], placement: "aboveEditor" },
    },
  });
  const box = html.indexOf('aria-label="Prompt"');
  expect(html.indexOf("above")).toBeLessThan(box);
  expect(html.indexOf("below 1\nbelow 2")).toBeGreaterThan(box);
});

it("shows the model and effort once, in the prompt box", () => {
  const html = render(talk);
  const box = html.indexOf('aria-label="Prompt"');
  const send = html.indexOf('aria-label="Send prompt"');
  for (const label of ["Model: Some Model", "Effort: medium"]) {
    expect(html.split(`aria-label="${label}"`)).toHaveLength(2);
    expect(html.indexOf(label)).toBeGreaterThan(box);
    expect(html.indexOf(label)).toBeLessThan(send);
  }
});

it("says in the prompt box what Pi waits for", () => {
  const dialogs: PiConversation["dialogs"] = [
    { type: "extension_ui_request", id: "a", method: "input", title: "Name" },
  ];
  const question = 'placeholder="Pi is waiting for your answer above"';
  expect(render({ status: "running", dialogs })).toContain(question);
  expect(render({ status: "running" })).toContain(
    'placeholder="Steer the current run"',
  );
  expect(render({}, "no node")).toContain('placeholder="Pi could not start"');
});

it("shows the state, the context and a button for the rest in the footer", () => {
  const html = render({
    status: "idle",
    statusTexts: { ext: "ext ready" },
    stats: {
      tokens: { input: 12_345, output: 1_200, cacheRead: 0, cacheWrite: 0 },
      cost: 0.1234,
      contextUsage: { tokens: 13_545, contextWindow: 1_000_000, percent: 1.35 },
    },
  });
  const footer = html.slice(html.indexOf("<footer"));
  for (const text of [
    "Ready",
    ">1%<",
    'aria-label="Context used: 13,545 (1.4%) of 1,000,000 tokens"',
    'aria-label="Session details"',
  ])
    expect(footer).toContain(text);
  expect(footer).not.toContain("ext ready");
  expect(footer).not.toContain("animate-pulse");
});

it("calls a compaction work in the footer, which pulses", () => {
  const html = render({
    status: "idle",
    items: [
      {
        kind: "notice",
        id: 1,
        notice: "compaction",
        status: "active",
        text: "Compacting",
      },
    ],
  });
  const footer = html.slice(html.indexOf("<footer"));
  expect(footer).toContain("Working");
  expect(footer).toContain("animate-pulse");
});

it("collapses every reply but the latest", () => {
  const reply = (
    id: number,
    text: string,
  ): PiConversation["items"][number] => ({
    kind: "assistant",
    id,
    blocks: [{ type: "text", text }],
    streaming: false,
    stopReason: "stop",
    error: null,
  });
  const html = render({
    status: "idle",
    items: [
      { kind: "user", id: 1, text: "First question" },
      reply(2, "Old answer"),
      { kind: "user", id: 3, text: "Second question" },
      reply(4, "New answer"),
    ],
  });
  expect(html).toContain("First question</p>");
  expect(html).not.toContain("Old answer");
  expect(html).toContain('aria-label="Show reply to: First question"');
  expect(html).toContain("New answer");
  expect(html.match(/aria-label="Collapse reply"/g)).toHaveLength(1);
});

it("shows a command with its output, and a button unless it was interactive", () => {
  const command = (output: string, interactive: boolean) =>
    render({
      status: "idle",
      items: [{ kind: "command", id: 1, text: "/mcp", output, interactive }],
    });
  const plain = command("one\n<b>two</b>", false);
  expect(plain).toContain("/mcp");
  expect(plain).toContain("one\n&lt;b&gt;two&lt;/b&gt;</pre>");
  expect(plain).toContain("Open in terminal");
  expect(plain).not.toContain("Done");

  const silent = command("", false);
  expect(silent).toContain("Done");
  expect(silent).toContain("Open in terminal");

  for (const html of [command("", true), command("text", true)]) {
    expect(html).toContain("/mcp");
    expect(html).not.toContain("Done");
    expect(html).not.toContain("Open in terminal");
  }
});

it("shows a sequence run as a card with a jump to its prompts", () => {
  const sequence = (status: string, steps: string[]) => {
    const run = parseSequence([
      JSON.stringify({
        id: "r1",
        kind: "specs",
        template: "implement",
        status,
        steps: steps.map((step, i) => ({
          id: `0${i + 1}`,
          status: step,
          attempts: 1,
        })),
      }),
    ]);
    if (!run) throw new Error("malformed run");
    return render({
      status: "idle",
      items: [
        { kind: "sequence", id: 1, run },
        {
          kind: "user",
          id: 2,
          text: "Spec two",
          step: { run: "r1", id: "02", attempt: 1 },
        },
      ],
    });
  };
  const running = sequence("running", ["completed", "running"]);
  expect(running).toContain("Sequence /implement</p>");
  expect(running).toContain("Running 2 of 2</p>");
  const bar = running.indexOf('aria-label="Sequence status"');
  expect(bar).toBeGreaterThan(running.indexOf('data-block="2"'));
  expect(bar).toBeLessThan(running.indexOf("<textarea"));
  expect(render(talk)).not.toContain('aria-label="Sequence status"');
  expect(running).toContain("animate-spin");
  expect(running).not.toContain(">Failed<");
  expect(running).not.toContain("Show output");

  const failed = sequence("failed", ["completed", "failed"]);
  expect(failed).toContain("1 of 2 done, 1 failed</p>");
  expect(failed).not.toContain("animate-spin");
  expect(failed).toContain(">Failed<");
  expect(failed.match(/Show output/g)).toHaveLength(1);
  expect(failed).toContain('data-block="2"');
});

it("shows the MCP button in place of the adapter's status text", () => {
  const mcp = "MCP: 0 servers enabled";
  const statusTexts = { ext: "ext ready", mcp };
  const button = (html: string) =>
    html.match(/<button[^>]*aria-label="MCP[^>]*>/)?.[0];

  const before = render({ status: "idle", statusTexts });
  expect(button(before)).toContain(`aria-label="${mcp}"`);
  expect(before.split(`>${mcp}<`)).toHaveLength(2);

  const servers = (
    ["connected", "failed", "needs-auth", "disabled"] as const
  ).map((status) => ({ name: status, status, toolCount: 0, reason: null }));
  const after = render({ status: "idle", statusTexts, mcp: { servers } });
  expect(button(after)).toContain(
    'aria-label="MCP servers: 3 of 4 on, 1 failed, sign-in needed"',
  );
  expect(after).toContain(">MCP 3/4<");
  expect(after).not.toContain(mcp);

  expect(button(render(talk))).toBeUndefined();
});

it("takes the font of the terminal only if the setting says so", () => {
  // The server renderer reads the initial state of the store.
  const initial = usePreferencesStore.getInitialState();
  expect(render({})).toContain("font-family:");
  initial.piTerminalFont = false;
  try {
    const html = render({});
    expect(html).not.toContain("font-family:");
    expect(html).not.toContain("letter-spacing:");
  } finally {
    initial.piTerminalFont = true;
  }
});
