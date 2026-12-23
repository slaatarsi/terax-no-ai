import type { PiConversation } from "./conversation";
import type { PiRequest } from "./view";

/** Widget and command of `src-tauri/pi-host/terax-host.ts`. */
export const MCP_KEY = "terax:mcp";

const STATUSES = [
  "connected",
  "cached",
  "failed",
  "needs-auth",
  "not-connected",
  "blocked",
  "disabled",
] as const;

export type PiMcpServer = {
  name: string;
  status: (typeof STATUSES)[number];
  toolCount: number;
  /** Why the server is blocked. */
  reason: string | null;
};

function parseServer(value: unknown): PiMcpServer[] {
  const { name, status, toolCount, reason } = (value ?? {}) as Record<
    string,
    unknown
  >;
  if (typeof name !== "string" || !name) return [];
  return [
    {
      name,
      status: STATUSES.find((known) => known === status) ?? "not-connected",
      toolCount: typeof toolCount === "number" ? toolCount : 0,
      reason: typeof reason === "string" ? reason : null,
    },
  ];
}

export function parseMcpReport(
  lines: string[] | undefined,
): { quiet: boolean } | { servers: PiMcpServer[] } | null {
  try {
    const { quiet, servers } = JSON.parse(lines?.[0] ?? "");
    if (typeof quiet === "boolean") return { quiet };
    return Array.isArray(servers)
      ? { servers: servers.flatMap(parseServer) }
      : null;
  } catch {
    return null;
  }
}

async function runCommand(request: PiRequest, message: string): Promise<void> {
  const { disposition } = await request({ type: "prompt", message });
  if (disposition !== "handled") {
    throw new Error(`Pi does not know the command ${message.split(" ")[0]}`);
  }
}

const helperCommand = (change: object) =>
  `/${MCP_KEY} ${JSON.stringify(change)}`;

async function runQuietly(
  request: PiRequest,
  messages: string[],
): Promise<void> {
  await runCommand(request, helperCommand({ quiet: true }));
  const quietOff = () => runCommand(request, helperCommand({ quiet: false }));
  try {
    for (const message of messages) await runCommand(request, message);
  } catch (error) {
    // The first error explains more than one that follows from it.
    await quietOff().catch(() => undefined);
    throw error;
  }
  await quietOff();
}

/** The last call of each Pi: one that hangs must not block the others. */
const lastCalls = new WeakMap<PiRequest, Promise<void>>();

function enqueue(request: PiRequest, messages: string[]): Promise<void> {
  const result = (lastCalls.get(request) ?? Promise.resolve()).then(() =>
    runQuietly(request, messages),
  );
  lastCalls.set(
    request,
    result.catch(() => undefined),
  );
  return result;
}

// The adapter starts on first use only, and `status` is such a use.
const READ_SERVERS = ["/mcp-adapter status", helperCommand({ refresh: true })];

/**
 * Pi answers with the `MCP_KEY` widget. Call this only when the commands of
 * Pi include `mcp-adapter`: an unknown command would start a model run.
 */
export function requestMcpServers(request: PiRequest): Promise<void> {
  return enqueue(request, READ_SERVERS);
}

/**
 * Turns servers on or off for this project and reloads Pi once. Call this only
 * when the commands of Pi include `mcp-adapter`, as for `requestMcpServers`.
 */
export async function changeMcpServers(
  request: PiRequest,
  changes: PiMcpChange[],
): Promise<void> {
  if (changes.some(({ name }) => /[\r\n]/.test(name))) {
    throw new Error("The name of an MCP server cannot contain a line break");
  }
  await enqueue(request, [
    ...changes.map(
      ({ name, enabled }) =>
        `/mcp-adapter ${enabled ? "enable" : "disable"} ${name}`,
    ),
    helperCommand({ reload: true }),
    ...READ_SERVERS,
  ]);
}

export type PiMcpChange = { name: string; enabled: boolean };

export const isServerOn = ({ status }: PiMcpServer) =>
  status !== "disabled" && status !== "blocked";

/** The staged changes that still differ from what the adapter reports. */
export function pendingChanges(
  changes: PiMcpChange[],
  servers: PiMcpServer[],
): PiMcpChange[] {
  return changes.filter(({ name, enabled }) => {
    const server = servers.find((candidate) => candidate.name === name);
    return (
      server && server.status !== "blocked" && isServerOn(server) !== enabled
    );
  });
}

/** `changes` must be pending: a change that is undone is only dropped. */
export function toggleChange(
  changes: PiMcpChange[],
  server: PiMcpServer,
): PiMcpChange[] {
  const { name } = server;
  return changes.some((change) => change.name === name)
    ? changes.filter((change) => change.name !== name)
    : [...changes, { name, enabled: !isServerOn(server) }];
}

/** The changes that did not arrive, for a server of any status. */
export function missedChanges(
  changes: PiMcpChange[],
  servers: PiMcpServer[],
): PiMcpChange[] {
  return changes.filter(
    ({ name, enabled }) =>
      !servers.some(
        (server) => server.name === name && isServerOn(server) === enabled,
      ),
  );
}

const STATUS_LABELS: Record<PiMcpServer["status"], string> = {
  connected: "Connected",
  cached: "Ready",
  "not-connected": "Not connected yet",
  "needs-auth": "Sign-in needed",
  failed: "Failed",
  disabled: "Off",
  blocked: "Blocked",
};

export function serverStateText(
  { status, toolCount, reason }: PiMcpServer,
  change: PiMcpChange | undefined,
): string {
  const parts = [(status === "blocked" && reason) || STATUS_LABELS[status]];
  if (toolCount > 0) {
    parts.push(toolCount === 1 ? "1 tool" : `${toolCount} tools`);
  }
  if (change) parts.push(`${change.enabled ? "on" : "off"} after apply`);
  return parts.join(", ");
}

export function serverCounts(servers: PiMcpServer[]) {
  const count = (status: PiMcpServer["status"]) =>
    servers.filter((server) => server.status === status).length;
  return {
    on: servers.filter(isServerOn).length,
    total: servers.length,
    failed: count("failed"),
    needsAuth: count("needs-auth"),
  };
}

/** Why changes cannot be applied now. A reload would end a sequence run. */
export function applyBlocker(
  { status, items }: Pick<PiConversation, "status" | "items">,
  changes: number,
): string | null {
  const sequenceRuns = items.some(
    (item) =>
      item.kind === "sequence" &&
      item.run.kind === "specs" &&
      item.run.status === "running",
  );
  if (sequenceRuns) return "A sequence is running. Apply when it is done.";
  if (status !== "idle") return "Pi is working. Apply when it is done.";
  return changes === 0 ? "No changes to apply." : null;
}

/** Whether a typed command asks for the menu instead of the adapter. */
export function opensMcpMenu(text: string): boolean {
  return /^\/mcp(-settings|-adapter)?\s*$/.test(text);
}
