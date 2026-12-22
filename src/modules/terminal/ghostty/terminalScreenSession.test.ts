import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TerminalFontSpec } from "./gpu/terminalVisuals";
import type { GhosttyInputControllerOptions } from "./input/GhosttyInputController";
import type { WebGlTerminalSurfaceOptions } from "./webgl/WebGlTerminalSurface";
import { TerminalScreenSession } from "./terminalScreenSession";

const h = vi.hoisted(() => ({
  createModel: vi.fn(),
  log: [] as string[],
  surface: null as WebGlTerminalSurfaceOptions | null,
  input: null as GhosttyInputControllerOptions | null,
  attach: vi.fn(),
  setFontMetrics: vi.fn(),
}));

vi.mock("@/lib/fonts", () => ({ ensureMonoFontsLoaded: async () => {} }));
vi.mock("@/lib/external-link", () => ({ openExternalUrl: vi.fn() }));
vi.mock("@/modules/terminal/lib/terminalClipboard", () => ({
  writeTerminalClipboard: vi.fn(),
}));
vi.mock("@/modules/settings/preferences", () => ({
  usePreferencesStore: {
    getState: () => ({
      terminalCursorBlink: true,
      terminalCursorStyle: "block",
    }),
  },
}));
vi.mock("./GhosttyCoreRuntime", () => ({
  getGhosttyCoreRuntime: () => ({ createModel: h.createModel }),
}));
vi.mock("./gpu/terminalVisuals", () => ({
  measureTerminalFont: async (font: unknown) => ({ font }),
  readTerminalGpuTheme: () => ({ palette: [] }),
  rgbToInt: () => 0,
}));
vi.mock("./input/GhosttyInputController", () => ({
  GhosttyInputController: class {
    constructor(options: GhosttyInputControllerOptions) {
      h.input = options;
    }
    dispose = () => h.log.push("input");
  },
}));
vi.mock("./webgl/WebGlTerminalSurface", () => ({
  WebGlTerminalSurface: class {
    constructor(options: WebGlTerminalSurfaceOptions) {
      h.surface = options;
    }
    attach = h.attach;
    setFontMetrics = h.setFontMetrics;
    detach = vi.fn();
    focus = vi.fn();
    setVisible = vi.fn();
    setFocused = vi.fn();
    setTheme = vi.fn();
    setCursorOptions = vi.fn();
    inputElement = vi.fn();
    eventTarget = vi.fn();
    dispose = () => h.log.push("surface");
  },
}));

const FONT = { family: "mono", size: 14 } as TerminalFontSpec;
const decoder = new TextDecoder();

function fakeModel() {
  return {
    cols: 80,
    rows: 24,
    write: vi.fn((bytes: Uint8Array) => h.log.push(decoder.decode(bytes))),
    setColors: vi.fn(),
    dispose: vi.fn(() => h.log.push("model")),
  };
}

function open() {
  const callbacks = { onInput: vi.fn(), onResize: vi.fn(), onError: vi.fn() };
  const session = new TerminalScreenSession({
    container: { clientWidth: 800 } as HTMLElement,
    font: FONT,
    visible: true,
    focused: true,
    ...callbacks,
  });
  return { session, ...callbacks };
}

const ready = () => vi.waitFor(() => expect(h.attach).toHaveBeenCalled());

beforeEach(() => {
  vi.stubGlobal("document", { fonts: { ready: Promise.resolve() } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.log = [];
  h.surface = null;
  h.input = null;
  h.attach.mockReset();
  h.setFontMetrics.mockReset();
  h.createModel.mockReset().mockImplementation(async () => fakeModel());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps output from before it is ready in order", async () => {
  const { session } = open();
  session.write("a");
  session.write("b");
  await ready();
  session.write("c");
  expect(h.log).toEqual(["a", "b", "c"]);
});

it("frees the model when disposed while loading", async () => {
  const model = fakeModel();
  let resolve = (_model: unknown) => {};
  h.createModel.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { session, onError } = open();
  session.write("a");
  await vi.waitFor(() => expect(h.createModel).toHaveBeenCalled());
  session.dispose();
  resolve(model);
  await vi.waitFor(() => expect(model.dispose).toHaveBeenCalledOnce());
  expect(h.surface).toBeNull();
  expect(model.write).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

it("disposes input, surface and model once, in that order", async () => {
  const { session } = open();
  await ready();
  session.dispose();
  session.dispose();
  session.write("late");
  expect(h.log).toEqual(["input", "surface", "model"]);
});

it("decodes a character split over two inputs", async () => {
  const { onInput } = open();
  await ready();
  const [first, ...rest] = new TextEncoder().encode("é");
  h.input?.onData(Uint8Array.of(first));
  expect(onInput).not.toHaveBeenCalled();
  h.input?.onData(Uint8Array.from(rest));
  expect(onInput.mock.calls).toEqual([["é"]]);
});

it("reports the first size, even the default one, and then only changes", async () => {
  const { onResize } = open();
  await ready();
  h.surface?.onFrame?.();
  h.surface?.onFrame?.();
  h.surface?.onResize(100, 30);
  h.surface?.onResize(100, 30);
  h.surface?.onFrame?.();
  expect(onResize.mock.calls).toEqual([
    [80, 24],
    [100, 30],
  ]);
});

it("uses negative model IDs that never repeat", async () => {
  for (let index = 0; index < 3; index += 1) {
    h.attach.mockClear();
    const { session } = open();
    await ready();
    session.dispose();
  }
  const ids = h.createModel.mock.calls.map(([options]) => options.leafId);
  expect(new Set(ids).size).toBe(3);
  expect(ids.every((id) => id < 0)).toBe(true);
});

it("reports a surface error once and frees everything", async () => {
  const { session, onError } = open();
  await ready();
  h.surface?.onError(new Error("context lost"));
  h.surface?.onError(new Error("again"));
  await Promise.resolve();
  expect(onError.mock.calls).toEqual([["context lost"]]);
  expect(h.log).toEqual(["input", "surface", "model"]);
  expect(() => session.setPresentation(true, true)).not.toThrow();
});

it("reports a surface that cannot attach", async () => {
  h.attach.mockImplementation(() => {
    throw new Error("pool exhausted");
  });
  const { onError } = open();
  await vi.waitFor(() =>
    expect(onError).toHaveBeenCalledWith("pool exhausted"),
  );
  expect(h.log).toEqual(["input", "surface", "model"]);
});

it("reports a model that cannot load", async () => {
  h.createModel.mockRejectedValue(new Error("no wasm"));
  const { onError } = open();
  await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("no wasm"));
});

it("applies a font that changed while loading", async () => {
  const { session } = open();
  await vi.waitFor(() => expect(h.createModel).toHaveBeenCalled());
  const font = { ...FONT, size: 20 };
  session.setFont(font);
  await vi.waitFor(() =>
    expect(h.setFontMetrics).toHaveBeenCalledWith({ font }),
  );
});
