import { openExternalUrl } from "@/lib/external-link";
import { ensureMonoFontsLoaded } from "@/lib/fonts";
import { usePreferencesStore } from "@/modules/settings/preferences";
import { writeTerminalClipboard } from "@/modules/terminal/lib/terminalClipboard";
import { getGhosttyCoreRuntime } from "./GhosttyCoreRuntime";
import type { GhosttyTerminalModelApi } from "./GhosttyTerminalModel";
import {
  measureTerminalFont,
  readTerminalGpuTheme,
  rgbToInt,
  type TerminalFontSpec,
} from "./gpu/terminalVisuals";
import { GhosttyInputController } from "./input/GhosttyInputController";
import {
  WebGlTerminalSurface,
  type WebGlTerminalSurfaceOptions,
} from "./webgl/WebGlTerminalSurface";

const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;

type TerminalScreenSessionOptions = {
  readonly container: HTMLElement;
  readonly font: TerminalFontSpec;
  readonly visible: boolean;
  readonly focused: boolean;
  readonly onInput: (data: string) => void;
  readonly onResize: (cols: number, rows: number) => void;
  readonly onError: (message: string) => void;
};

/** Real panes use positive IDs in the shared runtime, so these count down. */
let nextLeafId = -1;

/** A terminal model, surface and input controller without a PTY behind them. */
export class TerminalScreenSession {
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();
  private pending: string[] = [];
  private model: GhosttyTerminalModelApi | null = null;
  private surface: WebGlTerminalSurface | null = null;
  private input: GhosttyInputController | null = null;
  private font: TerminalFontSpec;
  private visible: boolean;
  private focused: boolean;
  private size: { cols: number; rows: number } | null = null;
  private disposed = false;

  constructor(private readonly options: TerminalScreenSessionOptions) {
    this.font = options.font;
    this.visible = options.visible;
    this.focused = options.focused;
    void this.start().catch(this.fail);
  }

  write(data: string): void {
    if (this.disposed) return;
    if (this.surface) this.model?.write(this.encoder.encode(data));
    else this.pending.push(data);
  }

  setPresentation(visible: boolean, focused: boolean): void {
    this.visible = visible;
    this.focused = focused;
    const { surface } = this;
    if (!surface) return;
    if (!visible) {
      surface.setVisible(false);
      surface.detach();
      return;
    }
    try {
      surface.attach(this.options.container);
      surface.setVisible(true);
      surface.setFocused(focused);
      if (focused) surface.focus();
    } catch (error) {
      this.fail(error);
    }
  }

  setFont(font: TerminalFontSpec): void {
    if (this.font === font) return;
    this.font = font;
    if (this.surface) void this.applyFont().catch(this.fail);
  }

  setCursorOptions(
    blink: boolean,
    style: WebGlTerminalSurfaceOptions["cursorStyle"],
  ): void {
    this.surface?.setCursorOptions(blink, style);
  }

  applyTheme(): void {
    if (!this.model || !this.surface) return;
    const theme = readTerminalGpuTheme();
    this.model.setColors(
      rgbToInt(theme.foreground),
      rgbToInt(theme.background),
      rgbToInt(theme.cursor),
      theme.palette.map(rgbToInt),
    );
    this.surface.setTheme(theme);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pending = [];
    this.input?.dispose();
    this.surface?.dispose();
    this.model?.dispose();
    this.input = null;
    this.surface = null;
    this.model = null;
  }

  private async start(): Promise<void> {
    await loadFonts();
    const font = this.font;
    const metrics = await measureTerminalFont(font);
    if (this.disposed) return;

    const theme = readTerminalGpuTheme();
    const {
      terminalCursorBlink: cursorBlink,
      terminalCursorStyle: cursorStyle,
    } = usePreferencesStore.getState();
    const model = await getGhosttyCoreRuntime().createModel({
      leafId: nextLeafId--,
      backend: "ghostty-webgl",
      cols: DEFAULT_COLS,
      rows: DEFAULT_ROWS,
      config: {
        // shortcut: the runtime raises 0 to its 1 MiB minimum, change that floor if history must be gone.
        scrollbackLimit: 0,
        fgColor: rgbToInt(theme.foreground),
        bgColor: rgbToInt(theme.background),
        cursorColor: rgbToInt(theme.cursor),
        palette: theme.palette.map(rgbToInt),
        cursorStyle,
        cursorBlink,
      },
    });
    if (this.disposed) {
      model.dispose();
      return;
    }
    this.model = model;

    const surface = new WebGlTerminalSurface({
      model,
      metrics,
      theme,
      cursorBlink,
      cursorStyle,
      onResize: this.reportSize,
      // The surface reports only changes, so a first fit of 80x24 is reported here.
      onFrame: () => {
        if (!this.size && this.options.container.clientWidth > 0)
          this.reportSize(model.cols, model.rows);
      },
      // Deferred: the surface may still be in the call that failed.
      onError: (error) => queueMicrotask(() => this.fail(error)),
      onOpenLink: (uri) =>
        void openExternalUrl(uri, () => this.surface?.focus()),
    });
    this.surface = surface;
    this.input = new GhosttyInputController({
      model,
      input: surface.inputElement(),
      pointerTarget: surface.eventTarget(),
      cellSize: () => surface.cellSize(),
      gridShiftY: () => surface.gridShiftY(),
      // No ConPTY sits in between, so mouse mode requests do arrive.
      isWindows: false,
      onData: (bytes) => {
        const data = this.decoder.decode(bytes, { stream: true });
        if (data) this.options.onInput(data);
      },
      getSelection: () => surface.getSelection(),
      onCopy: () => {
        const text = surface.getSelection();
        if (!text) return false;
        void writeTerminalClipboard(text).catch(() => {});
        return true;
      },
    });

    for (const data of this.pending.splice(0)) this.write(data);
    // Theme, cursor and font may have changed while the model loaded.
    this.applyTheme();
    const preferences = usePreferencesStore.getState();
    this.setCursorOptions(
      preferences.terminalCursorBlink,
      preferences.terminalCursorStyle,
    );
    if (this.font !== font) void this.applyFont().catch(this.fail);
    if (this.visible) this.setPresentation(true, this.focused);
  }

  private async applyFont(): Promise<void> {
    const { font } = this;
    await loadFonts();
    const metrics = await measureTerminalFont(font);
    if (this.font === font) this.surface?.setFontMetrics(metrics);
  }

  private readonly reportSize = (cols: number, rows: number): void => {
    if (this.size?.cols === cols && this.size.rows === rows) return;
    this.size = { cols, rows };
    this.options.onResize(cols, rows);
  };

  private readonly fail = (cause: unknown): void => {
    if (this.disposed) return;
    const error = cause instanceof Error ? cause : new Error(String(cause));
    console.error("[terax] terminal screen failed:", error);
    this.dispose();
    this.options.onError(error.message);
  };
}

async function loadFonts(): Promise<void> {
  await ensureMonoFontsLoaded();
  await document.fonts.ready;
}
