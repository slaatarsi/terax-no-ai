// Pi extension that Terax loads into `pi --mode rpc`, where `ctx.ui.custom()`
// does nothing. It draws those screens as terminal output for a Terax popup.
// It also reports what Pi loaded, which RPC mode does not.
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import * as piAgent from "@earendil-works/pi-coding-agent";
import * as piTui from "@earendil-works/pi-tui";

const KEY = "terax:screen";
const STARTUP_KEY = "terax:startup";
const HELPER_FILE = "terax-host.ts";

// Pi loads extensions again for each new session, but ids must stay unique.
const counter = globalThis as { __teraxScreenId?: number };

function parseAnswer(value: string): any[] {
  try {
    const messages = JSON.parse(value);
    return Array.isArray(messages) ? messages : [];
  } catch {
    return [];
  }
}

const isSize = (n: unknown) => Number.isInteger(n) && (n as number) > 0;

const hasFlag = (...names: string[]) =>
  process.argv.some((arg) => names.includes(arg));

function isInside(path: string): boolean {
  return path !== "" && !path.startsWith("..") && !isAbsolute(path);
}

function displayPath(path: string, cwd: string): string {
  const inProject = relative(cwd, path);
  if (isInside(inProject)) return inProject;
  const inHome = relative(homedir(), path);
  return isInside(inHome) ? `~${sep}${inHome}` : path;
}

/** The short names Pi's own startup screen uses. */
function extensionLabel(path: string, metadata?: any): string {
  const isIndex = /^index\.[cm]?[jt]s$/.test(basename(path));
  const source = String(metadata?.source ?? "");
  if (!metadata?.baseDir || !/^(npm|git):/.test(source)) {
    return basename(isIndex ? dirname(path) : path);
  }
  const name = source.replace(/^(npm|git):/, "");
  const inPackage = relative(metadata.baseDir, isIndex ? dirname(path) : path)
    .replace(/\\/g, "/")
    .replace(/^extensions(\/|$)/, "");
  return inPackage ? `${name}:${inPackage}` : name;
}

async function extensionLabels(cwd: string, settingsManager: any) {
  const labels = process.argv.flatMap((arg, index, args) =>
    ["-e", "--extension"].includes(args[index - 1]) &&
    basename(arg) !== HELPER_FILE
      ? [extensionLabel(arg)]
      : [],
  );
  if (!hasFlag("-ne", "--no-extensions")) {
    const manager = new piAgent.DefaultPackageManager({
      cwd,
      agentDir: piAgent.getAgentDir(),
      settingsManager,
    });
    // Pi has installed what it could; reading the list must not install more.
    const { extensions } = await manager.resolve(async () => "skip");
    for (const { path, enabled, metadata } of extensions) {
      if (enabled && !path.startsWith("builtin:")) {
        labels.push(extensionLabel(path, metadata));
      }
    }
  }
  return [...new Set(labels)];
}

async function reportStartup(ctx: any) {
  // Read first: `ctx` throws once another session has replaced this one.
  const { cwd, ui } = ctx;
  // Marks the start of the session, before other extensions notify.
  ui.setWidget(STARTUP_KEY, undefined);
  const models = (ctx.scopedModels ?? []).map(
    ({ model, thinkingLevel }: any) =>
      thinkingLevel ? `${model.id}:${thinkingLevel}` : model.id,
  );
  const agentDir = piAgent.getAgentDir();
  const settingsManager = piAgent.SettingsManager.create(cwd, agentDir, {
    projectTrusted: ctx.isProjectTrusted(),
  });
  // The setting that hides these details in the terminal.
  if (settingsManager.getQuietStartup() !== false) return;
  const context = hasFlag("-nc", "--no-context-files")
    ? []
    : piAgent
        .loadProjectContextFiles({ cwd, agentDir })
        .map(({ path }) => displayPath(path, cwd));
  const extensions = await extensionLabels(cwd, settingsManager).catch(
    () => [],
  );
  const startup = { version: piAgent.VERSION, models, context, extensions };
  ui.setWidget(STARTUP_KEY, [JSON.stringify(startup)]);
}

export default function (pi: ExtensionAPI) {
  const openScreens = new Set<() => void>();

  function showScreen(ui: any, factory: any, options: any): Promise<unknown> {
    const id = (counter.__teraxScreenId ?? 0) + 1;
    counter.__teraxScreenId = id;
    const overlay = options?.overlay ?? false;
    const send = (message: object) =>
      ui.setWidget(KEY, [JSON.stringify({ id, ...message })]);

    let pending = "";
    const flush = () => {
      if (pending) send({ type: "data", data: pending });
      pending = "";
    };
    const write = (data: string) => {
      if (!pending) queueMicrotask(flush);
      pending += data;
    };

    let onInput: ((data: string) => void) | undefined;
    let onResize: (() => void) | undefined;
    const terminal = {
      columns: 80,
      rows: 24,
      kittyProtocolActive: false,
      start(input: (data: string) => void, resize: () => void) {
        onInput = input;
        onResize = resize;
        write("\x1b[?2004h");
      },
      stop() {
        onInput = onResize = undefined;
        write("\x1b[?2004l");
      },
      async drainInput() {},
      write,
      moveBy(lines: number) {
        if (lines) write(`\x1b[${Math.abs(lines)}${lines > 0 ? "B" : "A"}`);
      },
      hideCursor: () => write("\x1b[?25l"),
      showCursor: () => write("\x1b[?25h"),
      clearLine: () => write("\x1b[K"),
      clearFromCursor: () => write("\x1b[J"),
      clearScreen: () => write("\x1b[2J\x1b[H"),
      setTitle() {},
      setProgress() {},
      setProgramStatus() {},
    };

    return new Promise((resolve, reject) => {
      const tui = new piTui.TuiAltScreen(terminal);
      const abort = new AbortController();
      let component: any;
      let closed = false;

      const disposeComponent = (c: any) => {
        try {
          c?.dispose?.();
        } catch {
          // Pi ignores dispose errors too.
        }
      };
      const finish = (settle: () => void) => {
        if (closed) return;
        closed = true;
        openScreens.delete(cancel);
        abort.abort();
        try {
          tui.stop({ preserveScreen: true });
        } catch {
          // The popup still has to close.
        }
        disposeComponent(component);
        flush();
        send({ type: "close" });
        settle();
      };
      const cancel = () => finish(() => resolve(undefined));
      const fail = (error: unknown) => finish(() => reject(error));

      const handle = (message: any) => {
        if (message?.type === "close") {
          cancel();
        } else if (
          message?.type === "input" &&
          typeof message.data === "string"
        ) {
          onInput?.(message.data);
        } else if (
          message?.type === "resize" &&
          isSize(message.cols) &&
          isSize(message.rows)
        ) {
          terminal.columns = message.cols;
          terminal.rows = message.rows;
          onResize?.();
        }
      };
      const readAnswers = async () => {
        while (!closed) {
          const value = await ui.input(`${KEY}:${id}`, undefined, {
            signal: abort.signal,
          });
          if (value === undefined) return cancel();
          for (const message of parseAnswer(value)) {
            if (closed) return;
            handle(message);
          }
        }
      };

      const mount = async () => {
        const c = await factory(
          tui,
          ui.theme,
          piTui.getKeybindings(),
          (result: unknown) => finish(() => resolve(result)),
        );
        if (closed) return disposeComponent(c);
        component = c;
        if (overlay) {
          const { overlayOptions } = options;
          const layout = overlayOptions
            ? typeof overlayOptions === "function"
              ? overlayOptions()
              : overlayOptions
            : c.width
              ? { width: c.width }
              : undefined;
          const overlayHandle = tui.showOverlay(c, layout);
          options.onHandle?.(overlayHandle);
        } else {
          tui.addChild(c);
          tui.setFocus(c);
        }
        if (!closed) tui.start();
      };

      openScreens.add(cancel);
      send({ type: "open", overlay });
      readAnswers().catch(fail);
      mount().catch(fail);
    });
  }

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "rpc") return;
    // Only informative: a Pi without these functions works as before.
    reportStartup(ctx).catch(() => undefined);
    if (
      typeof piTui.TuiAltScreen !== "function" ||
      typeof piTui.getKeybindings !== "function"
    ) {
      return;
    }
    const ui = ctx.ui as any;
    ui.custom = (factory: unknown, options: unknown) =>
      showScreen(ui, factory, options);
  });

  pi.on("session_shutdown", () => {
    for (const cancel of [...openScreens]) cancel();
  });
}
