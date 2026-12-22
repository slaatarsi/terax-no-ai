import { resolveFontFamily } from "@/lib/fonts";
import { usePreferencesStore } from "@/modules/settings/preferences";
import { useTerminalFont } from "@/modules/terminal/lib/useTerminalFont";
import { useTheme } from "@/modules/theme";
import { useEffect, useMemo, useRef } from "react";
import type { TerminalFontSpec } from "./gpu/terminalVisuals";
import { TerminalScreenSession } from "./terminalScreenSession";

export type TerminalScreenProps = {
  /** Sends output through `write`; keep it stable, a new function subscribes again. */
  subscribe: (write: (data: string) => void) => () => void;
  onInput: (data: string) => void;
  /** Called with the first fitted size, then only on changes. */
  onResize: (cols: number, rows: number) => void;
  focused: boolean;
  visible: boolean;
  /** The screen shows nothing after an error; mount a new one to retry. */
  onError: (message: string) => void;
};

/** Load it with `React.lazy`: it pulls in the terminal renderer. */
export default function TerminalScreen({
  subscribe,
  onInput,
  onResize,
  focused,
  visible,
  onError,
}: TerminalScreenProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<TerminalScreenSession | null>(null);
  const { fontFamily, fontSize, fontWeight } = useTerminalFont();
  const letterSpacing = usePreferencesStore(
    (state) => state.terminalLetterSpacing,
  );
  const zoomLevel = usePreferencesStore((state) => state.zoomLevel);
  const cursorBlink = usePreferencesStore((state) => state.terminalCursorBlink);
  const cursorStyle = usePreferencesStore((state) => state.terminalCursorStyle);
  const { resolvedMode, activeTheme } = useTheme();
  const font = useMemo<TerminalFontSpec>(
    () => ({
      family: resolveFontFamily(fontFamily),
      size: Math.max(4, Math.round(fontSize * zoomLevel)),
      lineHeight: 1.2,
      letterSpacing,
      weight: fontWeight,
    }),
    [fontFamily, fontSize, fontWeight, letterSpacing, zoomLevel],
  );
  const latest = useRef({ font, visible, focused, onInput, onResize, onError });
  latest.current = { font, visible, focused, onInput, onResize, onError };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const session = new TerminalScreenSession({
      container,
      font: latest.current.font,
      visible: latest.current.visible,
      focused: latest.current.focused,
      onInput: (data) => latest.current.onInput(data),
      onResize: (cols, rows) => latest.current.onResize(cols, rows),
      onError: (message) => latest.current.onError(message),
    });
    sessionRef.current = session;
    return () => {
      sessionRef.current = null;
      session.dispose();
    };
  }, []);

  useEffect(
    () => subscribe((data) => sessionRef.current?.write(data)),
    [subscribe],
  );

  useEffect(() => {
    sessionRef.current?.setPresentation(visible, focused);
  }, [visible, focused]);

  useEffect(() => {
    sessionRef.current?.setFont(font);
  }, [font]);

  useEffect(() => {
    sessionRef.current?.setCursorOptions(cursorBlink, cursorStyle);
  }, [cursorBlink, cursorStyle]);

  useEffect(() => {
    void resolvedMode;
    void activeTheme;
    const id = requestAnimationFrame(() => sessionRef.current?.applyTheme());
    return () => cancelAnimationFrame(id);
  }, [resolvedMode, activeTheme]);

  return (
    <div
      ref={containerRef}
      className="zoom-exempt relative h-full w-full overflow-hidden"
    />
  );
}
