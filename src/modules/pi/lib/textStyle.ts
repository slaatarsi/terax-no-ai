import type { CSSProperties } from "react";

const WEIGHTS: Record<string, number> = { normal: 400, bold: 700 };

/**
 * Redefines Tailwind's text sizes and weights below one element, so that every
 * part of a Pi tab follows the settings and keeps its place in the hierarchy.
 */
export function piTextStyle(size: number, weight: string): CSSProperties {
  const base = WEIGHTS[weight] ?? Number(weight);
  return {
    "--text-sm": `${size}px`,
    "--text-xs": `${size - 1}px`,
    "--font-weight-medium": Math.min(base + 100, 800),
    "--font-weight-semibold": Math.min(base + 200, 800),
    fontWeight: base,
  } as CSSProperties;
}
