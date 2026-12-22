import { currentWorkspaceEnv } from "@/modules/workspace";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useId, useMemo, useState } from "react";
import type { PiCommandInfo, PiModel } from "./protocol";
import {
  fileLookup,
  fileSuggestion,
  type PiSuggestion,
  type PiToken,
  suggestCommands,
  suggestModels,
} from "./suggestions";
import type { PiRequest } from "./view";

const FILE_DEBOUNCE_MS = 60;
const MAX_FILES = 50;

type DirEntry = { name: string; kind: string; gitignored: boolean };
type SearchResult = {
  hits: { rel: string; is_dir: boolean }[];
  cancelled: boolean;
};

/** Null if a newer search replaced this one. */
async function findFiles(
  query: string,
  cwd: string,
  requestKey: string,
): Promise<PiSuggestion[] | null> {
  const workspace = currentWorkspaceEnv();
  const lookup = fileLookup(query);
  if ("search" in lookup) {
    const { hits, cancelled } = await invoke<SearchResult>("fs_search", {
      root: cwd,
      query: lookup.search,
      limit: MAX_FILES,
      showHidden: true,
      requestKey,
      workspace,
    });
    if (cancelled) return null;
    return hits.map(({ rel, is_dir }) => fileSuggestion(rel, is_dir));
  }
  const { list, prefix } = lookup;
  const absolute = /^(\/|[a-zA-Z]:\/)/.test(list);
  const entries = await invoke<DirEntry[]>("fs_read_dir", {
    path: absolute ? list : `${cwd}/${list}`,
    showHidden: true,
    gitDecorations: true,
    workspace,
  });
  return entries
    .filter(
      ({ name, gitignored }) =>
        !gitignored &&
        name !== ".git" &&
        name.toLowerCase().startsWith(prefix.toLowerCase()),
    )
    .sort((a, b) => Number(b.kind === "dir") - Number(a.kind === "dir"))
    .slice(0, MAX_FILES)
    .map(({ name, kind }) => fileSuggestion(list + name, kind === "dir"));
}

/** `stale`: the list still belongs to an earlier query. */
export function usePiSuggestions(
  token: PiToken | null,
  cwd: string,
  request: PiRequest,
): { items: PiSuggestion[]; stale: boolean } {
  const requestKey = `pi-files-${useId()}`;
  const [commands, setCommands] = useState<PiCommandInfo[]>([]);
  const [models, setModels] = useState<PiModel[]>([]);
  const [files, setFiles] = useState<{
    query: string;
    items: PiSuggestion[];
  } | null>(null);
  const kind = token?.kind;
  const query = token?.query ?? "";

  // Read again each time a list opens: extensions can add commands later.
  useEffect(() => {
    let live = true;
    if (kind === "command") {
      request({ type: "get_commands" })
        .then((data) => live && setCommands(data.commands))
        .catch((e) => console.warn("[pi] get_commands failed:", e));
    } else if (kind === "model") {
      request({ type: "get_available_models" })
        .then((data) => live && setModels(data.models))
        .catch((e) => console.warn("[pi] get_available_models failed:", e));
    }
    return () => {
      live = false;
    };
  }, [kind, request]);

  useEffect(() => {
    if (kind !== "file") {
      setFiles(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      findFiles(query, cwd, requestKey)
        .then((items) => live && items && setFiles({ query, items }))
        // A folder that does not exist is normal while typing a path.
        .catch(() => live && setFiles({ query, items: [] }));
    }, FILE_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [kind, query, cwd, requestKey]);

  return useMemo(() => {
    if (kind === "command") {
      return { items: suggestCommands(commands, query), stale: false };
    }
    if (kind === "model") {
      return { items: suggestModels(models, query), stale: false };
    }
    if (kind === "file" && files) {
      return { items: files.items, stale: files.query !== query };
    }
    return { items: [], stale: false };
  }, [kind, query, commands, models, files]);
}
