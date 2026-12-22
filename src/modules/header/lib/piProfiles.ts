import { currentWorkspaceEnv, LOCAL_WORKSPACE } from "@/modules/workspace";
import { invoke } from "@tauri-apps/api/core";
import { homeDir, join } from "@tauri-apps/api/path";

// Names are typed into a shell, so anything beyond a plain word is rejected.
const PROFILE_FILE = /^(pi-[A-Za-z0-9_-]+)\.ps1$/;

export function piProfileCommands(fileNames: readonly string[]): string[] {
  return fileNames.flatMap((name) => PROFILE_FILE.exec(name)?.[1] ?? []);
}

/** Profile commands in `~/.pi-profiles`; WSL shells cannot see them. */
export async function loadPiProfiles(): Promise<string[]> {
  if (currentWorkspaceEnv().kind !== "local") return [];
  try {
    const entries = await invoke<{ name: string }[]>("fs_read_dir", {
      path: await join(await homeDir(), ".pi-profiles"),
      showHidden: false,
      workspace: LOCAL_WORKSPACE,
    });
    return piProfileCommands(entries.map((entry) => entry.name));
  } catch {
    return [];
  }
}
