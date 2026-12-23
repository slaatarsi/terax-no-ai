import type { PiCommandInfo, PiModel } from "./protocol";

export type PiToken = {
  kind: "command" | "model" | "file";
  query: string;
  /** The range of the draft that an accepted suggestion replaces. */
  from: number;
  to: number;
};

export type PiSuggestion = {
  /** Unique within one list. */
  id: string;
  label: string;
  detail?: string;
  badge?: string;
  insert: string;
  /** Cursor position within `insert`. */
  cursor: number;
};

/** Pi handles these in its terminal screen only, so Terax runs them itself. */
const BUILTIN_COMMANDS: PiCommandInfo[] = [
  { name: "model", description: "Switch the model", source: "builtin" },
  { name: "new", description: "Start a new session", source: "builtin" },
  {
    name: "compact",
    description: "Summarize the conversation to free context",
    source: "builtin",
  },
  { name: "name", description: "Name this session", source: "builtin" },
];

const FILE_TOKEN = /(?:^|[\s"'=(])(@(?:"([^"\n]*)|([^\s"]*)))$/;

export function findToken(text: string, cursor: number): PiToken | null {
  const before = text.slice(0, cursor);
  const command = /^\/(\S*)$/.exec(before);
  if (command) {
    return { kind: "command", query: command[1], from: 0, to: cursor };
  }
  const model = /^\/model[ \t]+([^\n]*)$/.exec(before);
  if (model) {
    const from = cursor - model[1].length;
    return { kind: "model", query: model[1], from, to: cursor };
  }
  const file = FILE_TOKEN.exec(before);
  if (!file) return null;
  const quoted = file[2] !== undefined;
  return {
    kind: "file",
    query: (file[2] ?? file[3]).replace(/\\/g, "/"),
    from: cursor - file[1].length,
    to: quoted && text[cursor] === '"' ? cursor + 1 : cursor,
  };
}

function isSubsequence(query: string, text: string): boolean {
  let at = 0;
  for (const char of text) if (char === query[at]) at++;
  return at === query.length;
}

/** Lower is better; null means no match. */
function matchRank(query: string, names: string[]): number | null {
  if (names.includes(query)) return 0;
  if (names.some((name) => name.startsWith(query))) return 1;
  if (names.some((name) => name.includes(query))) return 2;
  return names.some((name) => isSubsequence(query, name)) ? 3 : null;
}

function rank<T>(items: T[], query: string, names: (item: T) => string[]): T[] {
  const wanted = query.trim().toLowerCase();
  return items
    .map((item) => ({
      item,
      rank: matchRank(
        wanted,
        names(item).map((name) => name.toLowerCase()),
      ),
    }))
    .filter((entry) => entry.rank !== null)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map(({ item }) => item);
}

export function suggestCommands(
  commands: PiCommandInfo[],
  query: string,
): PiSuggestion[] {
  const taken = new Set(BUILTIN_COMMANDS.map(({ name }) => name));
  const all = [...BUILTIN_COMMANDS];
  for (const command of commands) {
    // Commands of the helper extension are not for typing.
    if (taken.has(command.name) || command.name.startsWith("terax:")) continue;
    taken.add(command.name);
    all.push(command);
  }
  return rank(all, query, ({ name }) => [
    name,
    name.replace(/^skill:/, ""),
  ]).map(({ name, description, source }) => {
    const insert = `/${name} `;
    return {
      id: name,
      label: `/${name}`,
      detail: description,
      badge: source === "builtin" ? undefined : source,
      insert,
      cursor: insert.length,
    };
  });
}

export function suggestModels(
  models: PiModel[],
  query: string,
): PiSuggestion[] {
  return rank(models, query, ({ provider, id, name }) => [
    id,
    name ?? id,
    `${provider}/${id}`,
  ]).map(({ provider, id, name }) => {
    const insert = `${provider}/${id}`;
    return {
      id: insert,
      label: name ?? id,
      detail: insert,
      insert,
      cursor: insert.length,
    };
  });
}

/** `path` uses forward slashes and has none at the end. */
export function fileSuggestion(path: string, isDir: boolean): PiSuggestion {
  const shown = isDir ? `${path}/` : path;
  const quoted = /\s/.test(shown);
  const reference = quoted ? `@"${shown}"` : `@${shown}`;
  // The cursor stays inside a folder, so its contents are suggested next.
  const insert = isDir ? reference : `${reference} `;
  return {
    id: shown,
    label: shown,
    insert,
    cursor: isDir && quoted ? insert.length - 1 : insert.length,
  };
}

/**
 * Folders are listed; everything else is a fuzzy search of the project.
 * Paths outside the project are not indexed, so they are always listed.
 */
export function fileLookup(
  query: string,
): { list: string; prefix: string } | { search: string } {
  const slash = query.lastIndexOf("/") + 1;
  const outside = /^(\.\.?\/|\/|[a-zA-Z]:\/)/.test(query);
  if (query === "" || query.endsWith("/") || outside) {
    return { list: query.slice(0, slash), prefix: query.slice(slash) };
  }
  return { search: query };
}

export function acceptSuggestion(
  draft: string,
  token: PiToken,
  suggestion: PiSuggestion,
): { draft: string; cursor: number } {
  return {
    draft:
      draft.slice(0, token.from) + suggestion.insert + draft.slice(token.to),
    cursor: token.from + suggestion.cursor,
  };
}
