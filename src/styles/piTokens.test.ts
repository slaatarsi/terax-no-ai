import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme } from "@/modules/theme/applyTheme";
import { listBuiltinThemes } from "@/modules/theme/themes";
import type { Theme, ThemeMode } from "@/modules/theme/types";

// Locks the readability of the chat tokens: each text token keeps a contrast of
// 4.5 on each chat surface, in every built-in theme.
const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

const TOKENS = [
  "pi-user",
  "pi-surface",
  "pi-inset",
  "pi-border-strong",
  "pi-secondary",
  "pi-muted",
  "success",
  "warning",
];
const TEXT = ["pi-secondary", "pi-muted", "success", "warning"];
const SURFACES = ["background", "pi-user", "pi-surface", "pi-inset"];
const MIN_CONTRAST = 4.5;

/** Solarized is low-contrast by design: its own foreground reaches only 3.70
 * (light) and 4.17 (dark), and secondary text is half foreground. The values
 * are the measured minimums, rounded down. */
const EXCEPTIONS: Record<string, number> = {
  "solarized light pi-secondary": 4.16,
  "solarized dark pi-secondary": 4.39,
};

type Vars = Map<string, string>;
type Rgb = readonly [number, number, number];

/** Custom properties of every top-level block with exactly this selector. */
function declarations(selector: string): Vars {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\r/g, "");
  const vars: Vars = new Map();
  for (const [, block] of source.matchAll(
    new RegExp(`^\\${selector} \\{([^}]*)\\}`, "gm"),
  )) {
    for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      vars.set(name, value.trim());
    }
  }
  return vars;
}

const LIGHT = declarations(":root");
const DARK = declarations(".dark");

/** The variables on `<html>` once `applyTheme` has run. */
function themeVars(theme: Theme, mode: ThemeMode): Vars {
  const vars: Vars = new Map([...LIGHT, ...(mode === "dark" ? DARK : [])]);
  vi.stubGlobal("document", {
    documentElement: {
      style: {
        removeProperty: () => {},
        setProperty: (name: string, value: string) => vars.set(name, value),
      },
    },
  });
  applyTheme(theme, mode);
  return vars;
}

function linear([r, g, b]: Rgb): Rgb {
  const channel = (v: number) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  return [channel(r), channel(g), channel(b)];
}

function oklabLightness(color: Rgb): number {
  const [r, g, b] = linear(color);
  return (
    0.2104542553 *
      Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) +
    0.793617785 *
      Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) -
    0.0040720468 *
      Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  );
}

/** Resolves only the forms the tokens use; any other form is an error. */
function resolve(value: string, vars: Vars): Rgb {
  if (value === "black") return [0, 0, 0];

  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
  if (hex) {
    const channel = (i: number) => Number.parseInt(hex[i], 16) / 255;
    return [channel(1), channel(2), channel(3)];
  }

  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return resolve(vars.get(ref[1]) ?? "", vars);

  const mix = /^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/.exec(value);
  if (mix) {
    const a = resolve(mix[1], vars);
    const b = resolve(mix[3], vars);
    const share = Number(mix[2]) / 100;
    const channel = (i: number) => a[i] * share + b[i] * (1 - share);
    return [channel(0), channel(1), channel(2)];
  }

  const pole =
    /^oklch\(from (.+) clamp\(0, \(([\d.]+) - l\) \* 1000, 1\) 0 0\)$/.exec(
      value,
    );
  if (pole) {
    return oklabLightness(resolve(pole[1], vars)) < Number(pole[2])
      ? [1, 1, 1]
      : [0, 0, 0];
  }

  throw new Error(`Cannot resolve color "${value}"`);
}

function contrast(a: Rgb, b: Rgb): number {
  const luminance = (color: Rgb) => {
    const [r, g, bl] = linear(color);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

afterEach(() => vi.unstubAllGlobals());

describe("chat tokens", () => {
  it.each(TOKENS)("registers %s as a Tailwind color", (token) => {
    expect(LIGHT.has(`--${token}`)).toBe(true);
    expect(css).toContain(`--color-${token}: var(--${token});`);
  });

  // Both modes for every theme: a dark-only theme also runs in light mode.
  const cases = listBuiltinThemes().flatMap((theme) =>
    (["light", "dark"] as const).map((mode) => ({ id: theme.id, theme, mode })),
  );

  it.each(cases)("stays readable in $id $mode", ({ id, theme, mode }) => {
    const vars = themeVars(theme, mode);
    for (const text of TEXT) {
      const color = resolve(`var(--${text})`, vars);
      const lowest = Math.min(
        ...SURFACES.map((s) => contrast(color, resolve(`var(--${s})`, vars))),
      );
      const name = `${id} ${mode} ${text}`;
      const exception = EXCEPTIONS[name];
      expect(lowest, name).toBeGreaterThanOrEqual(exception ?? MIN_CONTRAST);
      if (exception !== undefined) {
        expect(lowest, `${name} needs no exception`).toBeLessThan(MIN_CONTRAST);
      }
    }
  });
});
