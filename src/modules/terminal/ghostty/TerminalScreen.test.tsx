import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import TerminalScreen from "./TerminalScreen";

const h = vi.hoisted(() => ({
  effects: [] as (() => undefined | (() => void))[],
  sessions: [] as {
    options: Record<string, (...args: unknown[]) => void>;
    write: ReturnType<typeof vi.fn>;
    setPresentation: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }[],
}));

// There is no DOM in these tests: collect the effects and run them by hand.
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useEffect: (effect: () => undefined) => void h.effects.push(effect),
    useRef: (value: unknown) => ({ current: value ?? {} }),
  };
});
vi.mock("@/modules/theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/modules/terminal/lib/useTerminalFont", () => ({
  useTerminalFont: () => ({ fontFamily: "", fontSize: 14, fontWeight: "400" }),
}));
vi.mock("@/modules/settings/preferences", () => ({
  usePreferencesStore: (select: (state: object) => unknown) =>
    select({ terminalLetterSpacing: 0, zoomLevel: 1 }),
}));
vi.mock("./terminalScreenSession", () => ({
  TerminalScreenSession: class {
    write = vi.fn();
    setPresentation = vi.fn();
    setFont = vi.fn();
    setCursorOptions = vi.fn();
    applyTheme = vi.fn();
    dispose = vi.fn();
    constructor(readonly options: never) {
      h.sessions.push(this);
    }
  },
}));

afterEach(() => vi.unstubAllGlobals());

it("connects the owner to one session and disposes it on unmount", () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const unsubscribe = vi.fn();
  let write = (_data: string) => {};
  const props = {
    onInput: vi.fn(),
    onResize: vi.fn(),
    onError: vi.fn(),
    subscribe: (send: (data: string) => void) => {
      write = send;
      send("earlier");
      return unsubscribe;
    },
  };
  renderToString(<TerminalScreen {...props} visible focused={false} />);
  const cleanups = h.effects.map((effect) => effect());

  expect(h.sessions).toHaveLength(1);
  const [session] = h.sessions;
  write("later");
  expect(session.write.mock.calls).toEqual([["earlier"], ["later"]]);
  expect(session.setPresentation).toHaveBeenCalledWith(true, false);
  session.options.onInput("x");
  session.options.onResize(90, 20);
  session.options.onError("broken");
  expect(props.onInput).toHaveBeenCalledWith("x");
  expect(props.onResize).toHaveBeenCalledWith(90, 20);
  expect(props.onError).toHaveBeenCalledWith("broken");

  for (const cleanup of cleanups) cleanup?.();
  expect(session.dispose).toHaveBeenCalledOnce();
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(() => write("too late")).not.toThrow();
});
