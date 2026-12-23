// Pi extension that Terax loads into `pi --mode rpc`, where `ctx.ui.custom()`
// does nothing. It draws those screens as terminal output for a Terax popup.
// It also reports what Pi loaded and how Pi Sequence runs go, and handles the default model and effort,
// which RPC mode does not, and the MCP servers of `pi-mcp-adapter`.
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import * as piAgent from "@earendil-works/pi-coding-agent";
import * as piTui from "@earendil-works/pi-tui";

const KEY = "terax:screen";
const STARTUP_KEY = "terax:startup";
const MODELS_KEY = "terax:models";
const SEQUENCE_KEY = "terax:sequence";
const MCP_KEY = "terax:mcp";
const HELPER_FILE = "terax-host.ts";

// Documented by `pi-mcp-adapter` for other extensions.
const MCP_STATUS_EVENT = "pi-mcp-adapter/status/v1";

// Private state of the Pi Sequence extension: may be missing or look different.
const SEQUENCE_RUNTIME = Symbol.for("pi-sequence.runtime");
const SEQUENCE_INTERVAL_MS = 1000;
const MAX_SEQUENCE_TEXT = 2000;

// Pi loads extensions again for each new session, but ids must stay unique and
// a finished sequence run must not be reported again.
const shared = globalThis as {
  __teraxScreenId?: number;
  __teraxSequences?: Record<string, string>;
};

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
  const target = (isIndex ? dirname(path) : path).replace(/\\/g, "/");
  const inPackage = (name: string, rest: string) => {
    const short = rest.replace(/^extensions(\/|$)/, "");
    return short ? `${name}:${short}` : name;
  };
  // By path, because a profile can load an installed package with `-e`.
  const npm = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\/?(.*)$/.exec(target);
  if (npm) return inPackage(npm[1], npm[2]);
  const source = String(metadata?.source ?? "");
  if (metadata?.baseDir && source.startsWith("git:")) {
    const rest = relative(metadata.baseDir, target).replace(/\\/g, "/");
    return inPackage(source.slice("git:".length), rest);
  }
  return basename(target);
}

const isBuiltin = (path: string) => path.startsWith("builtin:");

async function extensionLabels(cwd: string, settingsManager: any) {
  const labels = process.argv.flatMap((arg, index, args) =>
    ["-e", "--extension"].includes(args[index - 1]) &&
    !isBuiltin(arg) &&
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
      if (enabled && !isBuiltin(path)) {
        labels.push(extensionLabel(path, metadata));
      }
    }
  }
  return [...new Set(labels)];
}

function openSettings(ctx: any) {
  return piAgent.SettingsManager.create(ctx.cwd, piAgent.getAgentDir(), {
    projectTrusted: ctx.isProjectTrusted(),
  });
}

const keyOf = ({ provider, id }: any) => `${provider}/${id}`;

/** The scoped models that these `enabledModels` patterns select. */
async function resolveScope(ctx: any, patterns: string[]): Promise<any[]> {
  if (patterns.length === 0) return [];
  const available = ctx.modelRegistry.getAvailable();
  const { scopedModels } = await piAgent.resolveModelScopeWithDiagnostics(
    patterns,
    { getAvailable: async () => available } as any,
  );
  return scopedModels;
}

async function reportModels(ctx: any, settings: any) {
  // From the settings: `ctx` keeps the scope the session started with.
  const scope = hasFlag("--models")
    ? ctx.scopedModels
    : await resolveScope(ctx, settings.getEnabledModels() ?? []);
  const scoped = scope.map(({ model }: any) => model);
  const inScope = new Set(scoped.map(keyOf));
  const others = ctx.modelRegistry
    .getAvailable()
    .filter((model: any) => !inScope.has(keyOf(model)));
  const report = {
    models: [...scoped, ...others].map((model: any) => ({
      provider: model.provider,
      id: model.id,
      name: model.name,
      scoped: inScope.has(keyOf(model)),
      defaultLevel: settings.getModelThinkingLevel(model.provider, model.id),
    })),
    defaultModel: `${settings.getDefaultProvider()}/${settings.getDefaultModel()}`,
    // Pi's own fallback for models without a default of their own.
    defaultLevel: settings.getDefaultThinkingLevel(),
  };
  ctx.ui.setWidget(MODELS_KEY, [JSON.stringify(report)]);
}

async function changeScope(ctx: any, settings: any, change: any) {
  if (hasFlag("--models")) throw new Error("--models sets the model scope");
  if (settings.getProjectSettings().enabledModels) {
    throw new Error("The settings of this project set the model scope");
  }
  const key = keyOf(change);
  let patterns: string[] = settings.getEnabledModels() ?? [];
  if (change.scoped) {
    patterns = [...patterns, key];
  } else {
    // Only a pattern that selects this model is replaced, by its other models.
    const kept = await Promise.all(
      patterns.map(async (pattern) => {
        const scope = await resolveScope(ctx, [pattern]);
        if (!scope.some(({ model }) => keyOf(model) === key)) return [pattern];
        return scope
          .filter(({ model }) => keyOf(model) !== key)
          .map(({ model, thinkingLevel }) =>
            thinkingLevel ? `${keyOf(model)}:${thinkingLevel}` : keyOf(model),
          );
      }),
    );
    patterns = kept.flat();
  }
  settings.setEnabledModels(patterns.length > 0 ? patterns : undefined);
}

/** Pi ignores a default model outside the scope when it starts. */
async function keepDefaultInScope(ctx: any, settings: any) {
  const patterns: string[] = settings.getEnabledModels() ?? [];
  const provider = settings.getDefaultProvider();
  const id = settings.getDefaultModel();
  if (patterns.length === 0 || !provider || !id) return;
  const key = keyOf({ provider, id });
  const scope = await resolveScope(ctx, patterns);
  if (patterns.includes(key) || scope.some((s) => keyOf(s.model) === key)) {
    return;
  }
  settings.setEnabledModels([...patterns, key]);
}

async function changeModels(args: string, ctx: any) {
  // Read each time: other Pi processes write these settings too.
  const settings = openSettings(ctx);
  const change = args.trim() ? JSON.parse(args) : {};
  if (change.defaultModel) {
    const { provider, id } = change.defaultModel;
    settings.setDefaultModelAndProvider(provider, id);
  }
  if (change.effort) {
    const { provider, id, level } = change.effort;
    if (level) settings.setModelThinkingLevel(provider, id, level);
    else settings.removeModelThinkingLevel(provider, id);
  }
  if (change.scope) await changeScope(ctx, settings, change.scope);
  if (change.scope || change.defaultModel) {
    await keepDefaultInScope(ctx, settings);
  }
  await settings.flush();
  const [failed] = settings.drainErrors();
  if (failed) throw failed.error;
  await reportModels(ctx, settings);
}

let lastChange: Promise<unknown> = Promise.resolve();

/** Terax sends this command itself, with a JSON change or nothing. */
function handleModels(args: string, ctx: any): Promise<void> {
  // One at a time: each change starts from the settings the last one wrote.
  const result = lastChange.then(() => changeModels(args, ctx));
  lastChange = result.catch(() => undefined);
  return result;
}

async function reportStartup(ctx: any) {
  // Read first: `ctx` throws once another session has replaced this one.
  const { cwd, ui } = ctx;
  const models = (ctx.scopedModels ?? []).map(
    ({ model, thinkingLevel }: any) =>
      thinkingLevel ? `${model.id}:${thinkingLevel}` : model.id,
  );
  const agentDir = piAgent.getAgentDir();
  const settingsManager = openSettings(ctx);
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

const textStart = (text?: string) => text?.slice(0, MAX_SEQUENCE_TEXT);

function specsRun({ running, state, control }: any) {
  // Running, but not here: a snapshot of a run in another Pi process.
  if (!state || (state.status === "running" && !running)) return null;
  return {
    id: state.id,
    kind: "specs",
    template: state.template,
    status: state.status,
    pausing: control.pauseRequested,
    stopOnFailure: state.config.stopOnFailure,
    startedAt: state.runStartedAt ?? state.createdAt,
    endedAt: state.status === "running" ? undefined : state.updatedAt,
    error: textStart(state.lastError),
    steps: state.tasks.map((task: any) => {
      const check = task.validation?.find(({ ok }: any) => !ok);
      return {
        id: task.id,
        path: task.rel,
        status: task.status,
        attempts: task.attempts,
        startedAt: task.startedAt,
        endedAt: task.finishedAt,
        reason: textStart(task.reason),
        summary: textStart(task.summary),
        check: check && {
          command: check.command,
          output: check.outputTail?.slice(-MAX_SEQUENCE_TEXT),
        },
      };
    }),
  };
}

function lanesRun({ lanes }: any) {
  const state = lanes?.state;
  if (!state || (state.status === "running" && !lanes.running)) return null;
  return {
    id: state.id,
    kind: "lanes",
    template: state.template,
    status: state.status,
    pausing: lanes.stopRequested,
    startedAt: state.createdAt,
    endedAt: state.status === "running" ? undefined : state.updatedAt,
    steps: state.lanes.map((lane: any) => ({
      id: lane.branch,
      status: lane.status,
      startedAt: lane.startedAt,
      endedAt: lane.finishedAt,
      reason: textStart(lane.error),
      progress:
        lane.total === undefined
          ? undefined
          : { done: lane.done, total: lane.total, current: lane.current },
      prUrl: lane.prUrl,
      log: lane.log,
    })),
  };
}

/** Sends the runs that changed. False if there is no Pi Sequence. */
function reportSequence(ctx: any): boolean {
  const runtime = (globalThis as any)[SEQUENCE_RUNTIME];
  if (!runtime) return false;
  shared.__teraxSequences ??= {};
  const sent = shared.__teraxSequences;
  for (const read of [specsRun, lanesRun]) {
    try {
      const run = read(runtime);
      const json = JSON.stringify(run);
      if (!run || sent[run.kind] === json) continue;
      ctx.ui.setWidget(SEQUENCE_KEY, [json]);
      sent[run.kind] = json;
    } catch {
      // Only informative: Pi must work the same without this report.
    }
  }
  return true;
}

/** Null for an empty snapshot, which only says that a session ended. */
function mcpReport(snapshot: any): string | null {
  if (snapshot?.version !== 1 || !snapshot.servers?.length) return null;
  const servers = snapshot.servers.map(
    ({ name, status, toolCount, blockedReason: reason }: any) => ({
      name,
      status,
      toolCount,
      reason,
    }),
  );
  return JSON.stringify({ servers });
}

export default function (pi: ExtensionAPI) {
  const openScreens = new Set<() => void>();
  let sequenceTimer: NodeJS.Timeout | undefined;
  // Kept, because `ctx.ui` throws after a reload, also after a failed one.
  let rpcUi: any;
  let mcpServers: string | undefined;

  const sendMcp = (json?: string) => {
    if (json) rpcUi?.setWidget(MCP_KEY, [json]);
  };

  const stopMcpReports = pi.events.on(MCP_STATUS_EVENT, (snapshot) => {
    try {
      const json = mcpReport(snapshot);
      if (!json || json === mcpServers) return;
      mcpServers = json;
      sendMcp(json);
    } catch {
      // Only informative: Pi must work the same without this report.
    }
  });

  async function handleMcp(args: string, ctx: any) {
    try {
      const { quiet, reload, refresh } = JSON.parse(args);
      if (typeof quiet === "boolean") sendMcp(JSON.stringify({ quiet }));
      if (refresh) sendMcp(mcpServers);
      if (reload) await ctx.reload();
    } catch (error) {
      // Thrown, it would become a line in the conversation.
      const message = error instanceof Error ? error.message : String(error);
      rpcUi?.notify(message, "error");
    }
  }

  function showScreen(ui: any, factory: any, options: any): Promise<unknown> {
    const id = (shared.__teraxScreenId ?? 0) + 1;
    shared.__teraxScreenId = id;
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

  pi.registerCommand(MODELS_KEY, {
    description: "Used by Terax for its model and effort menus",
    handler: handleModels,
  });

  pi.registerCommand(MCP_KEY, {
    description: "Used by Terax for its MCP server menu",
    handler: handleMcp,
  });

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "rpc") return;
    rpcUi = ctx.ui;
    sendMcp(mcpServers);
    // Only informative: a Pi without these functions works as before.
    reportStartup(ctx).catch(() => undefined);
    // On failure Terax shows the model and effort without menus.
    handleModels("", ctx).catch(() => undefined);
    sequenceTimer = setInterval(() => {
      if (!reportSequence(ctx)) clearInterval(sequenceTimer);
    }, SEQUENCE_INTERVAL_MS);
    sequenceTimer.unref();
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

  pi.on("before_agent_start", (_event, ctx) => {
    // Now, so that a spec is reported as running before its prompt arrives.
    if (ctx.mode === "rpc") reportSequence(ctx);
  });

  pi.on("session_shutdown", (_event, ctx) => {
    clearInterval(sequenceTimer);
    stopMcpReports();
    // Before the extensions of a next session can notify.
    if (ctx.mode === "rpc") ctx.ui.setWidget(STARTUP_KEY, undefined);
    for (const cancel of [...openScreens]) cancel();
  });
}
