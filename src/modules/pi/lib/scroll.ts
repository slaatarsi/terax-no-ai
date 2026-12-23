import type { ScrollMetrics } from "./view";

/** `scrollTop` can be fractional while the sizes are rounded. */
const TOLERANCE = 1;
const ANCHOR_MARGIN = 16;

export function isAtEnd({
  scrollTop,
  scrollHeight,
  clientHeight,
}: ScrollMetrics): boolean {
  return scrollHeight - clientHeight - scrollTop <= TOLERANCE;
}

/**
 * Where new output moves a view that follows it. An element that outgrows the
 * view stops there with its first line at the top, so it can be read in peace.
 * A view already past that line was sent there by the user and keeps following.
 */
export function followOutput(
  { scrollTop, scrollHeight, clientHeight }: ScrollMetrics,
  newestTop: number,
): { top: number; following: boolean } {
  const end = scrollHeight - clientHeight;
  const anchor = newestTop - ANCHOR_MARGIN;
  if (anchor < end - TOLERANCE && anchor >= scrollTop - TOLERANCE) {
    return { top: anchor, following: false };
  }
  return { top: end, following: true };
}

/** The top of the previous or next prompt, from tops in document order. */
export function promptTarget(
  tops: number[],
  direction: "previous" | "next",
  view: ScrollMetrics,
): number | null {
  if (direction === "previous") {
    const before = tops.filter((top) => top < view.scrollTop - TOLERANCE);
    return before[before.length - 1] ?? null;
  }
  // Prompts below the last scroll position are already in view.
  if (isAtEnd(view)) return null;
  return tops.find((top) => top > view.scrollTop + TOLERANCE) ?? null;
}
