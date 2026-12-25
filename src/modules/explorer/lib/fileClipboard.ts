import type { WorkspaceEnv } from "@/modules/workspace";
import { invoke } from "@tauri-apps/api/core";

type ClipboardFiles = { paths: string[]; cut: boolean };

/** What Terax put on the clipboard last. */
let own: (ClipboardFiles & { native: string[] | null }) | null = null;

/** Puts files on the system clipboard, so that other apps can paste them. */
export async function writeClipboardFiles(
  paths: string[],
  cut: boolean,
  workspace: WorkspaceEnv,
): Promise<void> {
  // The paths as the system has them, such as a WSL file seen from Windows.
  const native = await invoke<string[] | null>("fs_clipboard_write", {
    paths,
    cut,
    workspace,
  });
  own = { paths, cut, native };
  if (native === null) {
    // shortcut: outside Windows only Terax can paste the files, and only until
    // another app may have copied something; write the system clipboard there too.
    window.addEventListener(
      "blur",
      () => {
        own = null;
      },
      { once: true },
    );
  }
}

export async function readClipboardFiles(): Promise<ClipboardFiles> {
  if (own && own.native === null) return own;
  const files = await invoke<ClipboardFiles>("fs_clipboard_paths");
  const { native, paths } = own ?? {};
  const isOwn =
    native?.length === files.paths.length &&
    native.every((path, index) => path === files.paths[index]);
  return isOwn && paths ? { paths, cut: files.cut } : files;
}

/** After a move, so that a second paste does not look for the old files. */
export async function clearClipboardFiles(): Promise<void> {
  own = null;
  await invoke("fs_clipboard_write", { paths: [], cut: false }).catch((e) =>
    console.warn("Could not clear the clipboard", e),
  );
}
