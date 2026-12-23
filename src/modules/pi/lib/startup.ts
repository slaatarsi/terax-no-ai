import type { PiCommandInfo } from "./protocol";

/** The widget in which `src-tauri/pi-host/terax-host.ts` reports the startup. */
export const STARTUP_KEY = "terax:startup";

export type PiStartup = {
  version: string;
  /** Models the user limited the selection to; empty without a limit. */
  models: string[];
  context: string[];
  extensions: string[];
};

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === "string")
    : [];
}

export function parseStartup(lines: string[] | undefined): PiStartup | null {
  let value: unknown;
  try {
    value = JSON.parse(lines?.[0] ?? "");
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { version, models, context, extensions } = value as Record<
    string,
    unknown
  >;
  if (typeof version !== "string") return null;
  return {
    version,
    models: strings(models),
    context: strings(context),
    extensions: strings(extensions),
  };
}

/** The non-empty parts of the recap, in the order of Pi's terminal screen. */
export function startupSections(
  startup: PiStartup,
  commands: PiCommandInfo[],
): { label: string; items: string[] }[] {
  const names = (source: PiCommandInfo["source"]) =>
    commands.filter((c) => c.source === source).map((c) => c.name);
  const sorted = (items: string[]) =>
    [...items].sort((a, b) => a.localeCompare(b));
  return [
    { label: "Model scope", items: startup.models },
    { label: "Context", items: startup.context },
    {
      label: "Skills",
      items: sorted(names("skill").map((name) => name.replace(/^skill:/, ""))),
    },
    { label: "Prompts", items: sorted(names("prompt").map((n) => `/${n}`)) },
    { label: "Extensions", items: sorted(startup.extensions) },
  ].filter(({ items }) => items.length > 0);
}
