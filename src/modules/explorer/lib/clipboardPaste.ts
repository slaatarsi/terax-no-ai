import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import type { WorkspaceEnv } from "@/modules/workspace";
import { clearClipboardFiles, readClipboardFiles } from "./fileClipboard";

export function parentDir(path: string, fallback: string): string {
  const i = path.lastIndexOf("/");
  if (i === 0) return "/";
  if (i === 2 && /^[a-z]:\//i.test(path)) return path.slice(0, 3);
  return i > 0 ? path.slice(0, i) : fallback;
}

// Paste lands inside the selected folder, beside the selected file, or at the
// root when nothing is selected.
export function pasteTargetDir(
  selected: string | null,
  isDir: (path: string) => boolean | undefined,
  rootPath: string,
): string {
  if (!selected) return rootPath;
  return isDir(selected) ? selected : parentDir(selected, rootPath);
}

/** Ctrl, or Cmd on macOS, with `key` and nothing else. */
export function isModShortcut(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  key: string,
  isMac: boolean,
): boolean {
  if (e.key.toLowerCase() !== key || e.altKey || e.shiftKey) return false;
  return isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

export type CopyResult = {
  created: string[];
  failed: { source: string; message: string }[];
};

type PasteOptions = {
  root: string;
  workspace: WorkspaceEnv;
  isCurrent: () => boolean;
  refresh: (destDir: string) => Promise<boolean>;
  /** Moves items inside `root`; it asks about conflicts and reports errors. */
  move: (sources: string[], destDir: string) => Promise<void>;
};

export function reportCopyFailures(result: CopyResult): void {
  if (result.failed.length === 0) return;
  const first = result.failed[0];
  const count = result.failed.length;
  toast.error(`Could not copy ${count} ${count === 1 ? "item" : "items"}`, {
    description: `${first.source}: ${first.message}`,
  });
}

export async function pasteClipboardFiles(
  targetDir: string,
  { root, workspace, isCurrent, refresh, move }: PasteOptions,
): Promise<string[]> {
  let destDir = targetDir;
  let copyStarted = false;
  try {
    const { paths: sources, cut } = await readClipboardFiles();
    if (!isCurrent()) return [];
    if (sources.length === 0) {
      toast.message("No files on the clipboard");
      return [];
    }
    // A folder is still selected right after it was copied: paste beside it.
    if (destDir !== root && sources.includes(destDir)) {
      destDir = parentDir(destDir, root);
    }
    // Items from elsewhere are copied, and the originals stay.
    const prefix = root.endsWith("/") ? root : `${root}/`;
    if (cut && sources.every((path) => path.startsWith(prefix))) {
      await move(sources, destDir);
      await clearClipboardFiles();
      if (!isCurrent() || !(await refresh(destDir)) || !isCurrent()) return [];
      const dest = destDir.endsWith("/") ? destDir : `${destDir}/`;
      return sources.map(
        (path) => dest + path.slice(path.lastIndexOf("/") + 1),
      );
    }
    copyStarted = true;
    const result = await invoke<CopyResult>("fs_copy", {
      sources,
      destDir,
      root,
      workspace,
      renameOnConflict: true,
    });
    reportCopyFailures(result);
    if (!isCurrent()) return [];
    const refreshed = await refresh(destDir);
    return refreshed && isCurrent() ? result.created : [];
  } catch (err) {
    toast.error(`Paste failed: ${String(err)}`);
    if (copyStarted && isCurrent()) await refresh(destDir);
    return [];
  }
}
