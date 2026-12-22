import { createContext } from "react";

/** Opens a path as a tool names it: absolute, or relative to the tab's folder. */
export const PiOpenFileContext = createContext<(path: string) => void>(
  () => {},
);

const WINDOWS_PATH = /^(?:[a-z]:[\\/]|\\\\)/i;

/** The absolute path, with forward slashes, that Pi means by `path`. */
export function resolveToolPath(
  path: string,
  cwd: string,
  home: string | null,
): string {
  let base = cwd;
  let full = path;
  if (WINDOWS_PATH.test(cwd) || WINDOWS_PATH.test(path)) {
    base = cwd.replace(/\\/g, "/");
    full = path
      .replace(/\\/g, "/")
      // Pi accepts the drive paths of Git Bash, Cygwin and WSL.
      .replace(
        /^\/(?:mnt\/|cygdrive\/)?([a-z])(?=\/|$)/i,
        (_, drive: string) => `${drive.toUpperCase()}:`,
      );
  }
  if (home && /^~(?:\/|$)/.test(full)) full = home + full.slice(1);
  if (!/^(?:\/|[a-z]:(?:\/|$))/i.test(full)) full = `${base}/${full}`;

  const root = /^(?:\/\/[^/]+\/[^/]+|[a-z]:)?\/?/i.exec(full)?.[0] ?? "";
  const parts: string[] = [];
  for (const part of full.slice(root.length).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return root + parts.join("/");
}
