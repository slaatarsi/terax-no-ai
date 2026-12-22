import { quoteShellPath } from "./quoteShellPath";

/**
 * `unknown` until the shell shows its first prompt. A shell without prompt
 * markers (cmd.exe) would never report that Pi exited, so it stays `unknown`.
 */
export type PiState = "unknown" | "shell" | "pi";

export type PiEvent = { type: "prompt" } | { type: "title"; title: string };

/** Programs Pi runs replace its title, so only a prompt ends the `pi` state. */
export function nextPiState(state: PiState, event: PiEvent): PiState {
  if (event.type === "prompt") return "shell";
  return state === "shell" && event.title.startsWith("π - ") ? "pi" : state;
}

type PiTargetInput = {
  activeLeafId: number | null;
  /** Most recently active first; may include leaves of other spaces. */
  recentLeafIds: readonly number[];
  spaceLeafIds: readonly number[];
  isRunningPi: (leafId: number) => boolean;
};

export function choosePiTarget({
  activeLeafId,
  recentLeafIds,
  spaceLeafIds,
  isRunningPi,
}: PiTargetInput): number | null {
  const candidates =
    activeLeafId === null ? recentLeafIds : [activeLeafId, ...recentLeafIds];
  return (
    candidates.find((id) => spaceLeafIds.includes(id) && isRunningPi(id)) ??
    null
  );
}

export type LineRange = { first: number; last: number };

/** Null when the path holds control characters, which could submit or escape. */
export function buildPiReference(
  path: string,
  piCwd: string | null,
  lines?: LineRange | null,
): string | null {
  if (/\p{Cc}/u.test(path)) return null;
  let target = path.replace(/\\/g, "/");
  if (piCwd !== null) {
    const root = `${piCwd.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
    const fold = (p: string) => (/^[A-Za-z]:/.test(p) ? p.toLowerCase() : p);
    if (target.length > root.length && fold(target).startsWith(fold(root))) {
      target = target.slice(root.length);
      // A leading "@" would open Pi's file search.
      if (target.startsWith("@")) target = `./${target}`;
    }
  }
  const range = !lines
    ? ""
    : lines.first === lines.last
      ? `:${lines.first}`
      : `:${lines.first}-${lines.last}`;
  return `${quoteShellPath(target)}${range} `;
}

const POLL_MS = 50;

export async function waitUntil(
  condition: () => boolean,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return true;
}
