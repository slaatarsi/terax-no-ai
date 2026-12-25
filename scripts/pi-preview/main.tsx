import "@/styles/globals.css";

import {
  initialConversation,
  type PiConversation,
  reduceConversation,
} from "@/modules/pi/lib/conversation";
import type { PiCommand } from "@/modules/pi/lib/protocol";
import type { PiRequest } from "@/modules/pi/lib/view";
import { PiPaneView } from "@/modules/pi/PiPane";
import { ThemeProvider } from "@/modules/theme";
import { applyTheme } from "@/modules/theme/applyTheme";
import { getBuiltinTheme } from "@/modules/theme/themes";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { Profiler } from "react";
import { createRoot } from "react-dom/client";
import { CWD, fixture, HOME, LONG_BRANCH, streamEvents } from "./fixtures";

declare global {
  interface Window {
    /** Set in `index.html`; `shoot.mjs` listens. */
    report: (data: {
      ready?: true;
      stream?: { commits: number; ms: number };
    }) => Promise<Response>;
  }
}

const params = new URLSearchParams(location.search);
const state = params.get("state") ?? "talk";
const themeId = params.get("theme") ?? "terax-default";
const mode = params.get("mode") === "light" ? "light" : "dark";
const width = Number(params.get("width")) || 1100;
const dialog = params.get("dialog") ?? "select";
const clicks = params.getAll("click");

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

mockWindows("main");
mockIPC((command) => {
  switch (command) {
    case "git_resolve_repo":
      return {
        repoRoot: CWD,
        branch: state === "wide" ? LONG_BRANCH : "feat/local-updates",
        upstream: null,
        isDetached: false,
      };
    case "git_list_branches":
      return {
        branches: [
          {
            name: "fix/scroll-anchor",
            kind: "worktree",
            worktreePath: `${CWD}.worktrees/fix-scroll-anchor`,
            isHead: false,
            isDetached: false,
          },
        ],
      };
    case "fs_search":
      return {
        hits: [{ rel: "src/modules/pi/PiPane.tsx", is_dir: false }],
        cancelled: false,
      };
    case "fs_read_dir":
      return [{ name: "src", kind: "dir", gitignored: false }];
    // The theme provider reads the preferences; the terminal font needs it.
    case "plugin:store|load":
      return 1;
    case "plugin:store|entries":
      return [
        ["theme", mode],
        ["themeId", themeId],
      ];
    case "plugin:store|get":
      return [null, false];
    default:
      throw new Error(`The preview has no answer for "${command}"`);
  }
}, { shouldMockEvents: true });

const answers: Partial<Record<PiCommand["type"], unknown>> = {
  prompt: { disposition: "handled" },
  get_available_thinking_levels: {
    levels: ["off", "minimal", "low", "medium", "high"],
  },
};
const onRequest = (async (command: PiCommand) =>
  answers[command.type]) as PiRequest;
const nothing = async () => {};
// The same list each time, as in the app.
const NO_SCREENS: [] = [];

document.documentElement.classList.toggle("dark", mode === "dark");
const theme = getBuiltinTheme(themeId);
if (!theme) console.error(`Unknown theme "${themeId}"`);
// The default theme is the bare stylesheet.
else if (themeId !== "terax-default") applyTheme(theme, mode);

const root = createRoot(document.getElementById("root") as HTMLElement);
const profile = { commits: 0, ms: 0 };

function render(conversation: PiConversation) {
  root.render(
    // On a wrapper, because Edge has a minimum window width.
    <div style={{ width, height: "100%" }}>
      <Profiler
        id="pi"
        onRender={(_id, _phase, actualDuration) => {
          profile.commits++;
          profile.ms += actualDuration;
        }}
      >
        <ThemeProvider defaultMode={mode}>
        <PiPaneView
          conversation={conversation}
          startError={null}
          screens={NO_SCREENS}
          profile={null}
          cwd={CWD}
          home={HOME}
          visible
          onRequest={onRequest}
          onSend={nothing}
          onStop={async () => ({ restored: [], error: null })}
          onRestart={nothing}
          onAnswer={nothing}
          onOpenInTerminal={nothing}
          onOpenWorktree={nothing}
          onPickSession={nothing}
        />
        </ThemeProvider>
      </Profiler>
    </div>,
  );
}

/** One render per tick, as often as `eventBatcher.ts` flushes in the app. */
async function stream(start: PiConversation) {
  profile.commits = 0;
  profile.ms = 0;
  let conversation = start;
  for (const events of streamEvents()) {
    conversation = events.reduce(reduceConversation, conversation);
    render(conversation);
    await wait(32);
  }
  await wait(500);
  const { commits } = profile;
  const ms = Math.round(profile.ms);
  const output = document.getElementById("stream-result") as HTMLElement;
  output.textContent = `${commits} commits, ${ms} ms`;
  await window.report({ stream: { commits, ms } });
}

/** Menus open on `pointerdown`, everything else on `click`. */
function clickAll(selector: string) {
  const elements = document.querySelectorAll<HTMLElement>(selector);
  if (elements.length === 0) console.error(`Nothing matches "${selector}"`);
  for (const element of elements) {
    element.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, cancelable: true }),
    );
    element.click();
  }
}

/** Content wider than the pane is cut off or scrolls it sideways. */
function checkWidth() {
  for (const selector of [
    "[data-pi-pane]",
    '[aria-label="Pi conversation"]',
    "[data-pi-pane] > header",
    "[data-pi-pane] > footer",
  ]) {
    const element = document.querySelector(selector);
    if (element && element.scrollWidth > element.clientWidth) {
      console.error(
        `${selector} is ${element.scrollWidth}px wide in ${element.clientWidth}px`,
      );
    }
  }
}

const conversation = fixture(state, dialog);
if (!conversation) console.error(`Unknown state "${state}"`);
render(conversation ?? initialConversation);
// The git lookup, the thinking levels and the highlighted code arrive later.
await wait(500);
if (conversation && state === "stream") await stream(conversation);
for (const selector of clicks) {
  clickAll(selector);
  await wait(300);
}
await document.fonts.ready;
checkWidth();
await window.report({ ready: true });
