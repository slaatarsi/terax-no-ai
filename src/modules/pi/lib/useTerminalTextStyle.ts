import { resolveFontFamily } from "@/lib/fonts";
import { usePreferencesStore } from "@/modules/settings/preferences";
import { measureTerminalFont } from "@/modules/terminal/ghostty/gpu/terminalVisuals";
import { useTerminalFont } from "@/modules/terminal/lib/useTerminalFont";
import { type CSSProperties, useEffect, useState } from "react";

const ADVANCE_SIZE = 1000;

/**
 * The font and the character spacing of the terminal, for text of `size`. The
 * terminal rounds each cell up to whole device pixels, so its letters stand
 * further apart than its letter spacing setting says.
 */
export function useTerminalTextStyle(size: number): CSSProperties {
  const { fontFamily, fontSize, fontWeight } = useTerminalFont();
  const setting = usePreferencesStore((s) => s.terminalLetterSpacing);
  const zoomLevel = usePreferencesStore((s) => s.zoomLevel);
  const family = resolveFontFamily(fontFamily);
  const [spacingEm, setSpacingEm] = useState(0);

  // shortcut: a move to a screen with another scale is not measured again,
  // listen for it if the spacing visibly differs there.
  useEffect(() => {
    let stale = false;
    const terminalSize = Math.max(4, Math.round(fontSize * zoomLevel));
    const font = { family, lineHeight: 1.2, weight: fontWeight };
    Promise.all([
      measureTerminalFont({
        ...font,
        size: terminalSize,
        letterSpacing: setting,
      }),
      measureTerminalFont({ ...font, size: ADVANCE_SIZE, letterSpacing: 0 }, 1),
    ])
      .then(([cell, glyph]) => {
        if (stale) return;
        setSpacingEm(
          cell.cellWidth / terminalSize - glyph.cellWidth / ADVANCE_SIZE,
        );
      })
      .catch((e) => console.warn("Could not measure the terminal font", e));
    return () => {
      stale = true;
    };
  }, [family, fontSize, fontWeight, setting, zoomLevel]);

  return {
    "--font-mono": family,
    fontFamily: family,
    fontVariantLigatures: "none",
    letterSpacing: `${(spacingEm * size).toFixed(3)}px`,
  } as CSSProperties;
}
