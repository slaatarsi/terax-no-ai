import { expect, it } from "vitest";
import {
  applyBlocker,
  changeMcpServers,
  missedChanges,
  opensMcpMenu,
  type PiMcpServer,
  parseMcpReport,
  pendingChanges,
  requestMcpServers,
  serverCounts,
  serverStateText,
  toggleChange,
} from "./mcpServers";
import { parseSequence } from "./sequence";
import type { PiRequest } from "./view";

const QUIET_ON = '/terax:mcp {"quiet":true}';
const QUIET_OFF = '/terax:mcp {"quiet":false}';
const RELOAD = '/terax:mcp {"reload":true}';
const REFRESH = '/terax:mcp {"refresh":true}';
const STATUS = "/mcp-adapter status";

/** A Pi that rejects or does not know the commands in `answers`. */
function fakePi(answers: Record<string, Error | "started"> = {}) {
  const sent: string[] = [];
  const request = (async ({ message }: { message: string }) => {
    sent.push(message);
    await Promise.resolve();
    const answer = answers[message] ?? "handled";
    if (answer instanceof Error) throw answer;
    return { disposition: answer };
  }) as unknown as PiRequest;
  return { sent, request };
}

it("parses servers and drops what it cannot read", () => {
  const servers = [
    { name: "a", status: "connected", toolCount: 3 },
    { name: "b c", status: "new", toolCount: "x", reason: 1 },
    { name: "d", status: "blocked", toolCount: 0, reason: "not trusted" },
    { status: "connected" },
    { name: "" },
    null,
    "e",
  ];
  expect(parseMcpReport([JSON.stringify({ servers })])).toEqual({
    servers: [
      { name: "a", status: "connected", toolCount: 3, reason: null },
      { name: "b c", status: "not-connected", toolCount: 0, reason: null },
      { name: "d", status: "blocked", toolCount: 0, reason: "not trusted" },
    ],
  });
  expect(parseMcpReport(['{"quiet":false}'])).toEqual({ quiet: false });
  for (const line of ["", "null", "{}", '{"servers":{}}']) {
    expect(parseMcpReport([line])).toBeNull();
  }
  expect(parseMcpReport(undefined)).toBeNull();
});

it("reads the servers quietly", async () => {
  const { sent, request } = fakePi();
  await requestMcpServers(request);
  expect(sent).toEqual([QUIET_ON, STATUS, REFRESH, QUIET_OFF]);
});

it("applies all changes with one reload", async () => {
  const { sent, request } = fakePi();
  await changeMcpServers(request, [
    { name: "a", enabled: false },
    { name: "b c", enabled: true },
  ]);
  expect(sent).toEqual([
    QUIET_ON,
    "/mcp-adapter disable a",
    "/mcp-adapter enable b c",
    RELOAD,
    STATUS,
    REFRESH,
    QUIET_OFF,
  ]);
});

it("turns quiet off after a failure and throws the first error", async () => {
  const { sent, request } = fakePi({
    [RELOAD]: new Error("first"),
    [QUIET_OFF]: new Error("second"),
  });
  await expect(changeMcpServers(request, [])).rejects.toThrow("first");
  expect(sent).toEqual([QUIET_ON, RELOAD, QUIET_OFF]);
});

it("runs calls one after the other, also after a failed one", async () => {
  const { sent, request } = fakePi({ [RELOAD]: new Error("busy") });
  const change = changeMcpServers(request, []);
  const read = requestMcpServers(request);
  await expect(change).rejects.toThrow("busy");
  await read;
  expect(sent).toEqual([
    QUIET_ON,
    RELOAD,
    QUIET_OFF,
    QUIET_ON,
    STATUS,
    REFRESH,
    QUIET_OFF,
  ]);
});

it("stops when the adapter or the helper is missing", async () => {
  const noAdapter = fakePi({ [STATUS]: "started" });
  await expect(requestMcpServers(noAdapter.request)).rejects.toThrow(
    "/mcp-adapter",
  );
  expect(noAdapter.sent).toEqual([QUIET_ON, STATUS, QUIET_OFF]);

  const noHelper = fakePi({ [QUIET_ON]: "started" });
  await expect(requestMcpServers(noHelper.request)).rejects.toThrow(
    "/terax:mcp",
  );
  expect(noHelper.sent).toEqual([QUIET_ON]);
});

it("sends nothing for a name with a line break", async () => {
  const { sent, request } = fakePi();
  const changes = [
    { name: "a", enabled: true },
    { name: "b\nc", enabled: true },
  ];
  await expect(changeMcpServers(request, changes)).rejects.toThrow(
    "line break",
  );
  expect(sent).toEqual([]);
});

const server = (
  name: string,
  status: PiMcpServer["status"],
  patch: Partial<PiMcpServer> = {},
): PiMcpServer => ({ name, status, toolCount: 0, reason: null, ...patch });

it("stages a change and drops it when it is toggled back", () => {
  const off = server("a", "disabled");
  const on = server("b", "failed");
  const one = toggleChange([], off);
  const two = toggleChange(one, on);
  expect(two).toEqual([
    { name: "a", enabled: true },
    { name: "b", enabled: false },
  ]);
  expect(toggleChange(two, off)).toEqual([{ name: "b", enabled: false }]);
});

it("compares changes with what the adapter reports now", () => {
  const changes = ["done", "open", "blocked", "gone"].map((name) => ({
    name,
    enabled: true,
  }));
  const servers = [
    server("done", "cached"),
    server("open", "disabled"),
    server("blocked", "blocked"),
  ];
  const names = (list: { name: string }[]) => list.map(({ name }) => name);
  expect(names(pendingChanges(changes, servers))).toEqual(["open"]);
  expect(names(missedChanges(changes, servers))).toEqual([
    "open",
    "blocked",
    "gone",
  ]);
});

it("names the state of a server", () => {
  const text = (...args: Parameters<typeof server>) =>
    serverStateText(server(...args), undefined);
  expect(text("a", "connected", { toolCount: 23 })).toBe("Connected, 23 tools");
  expect(text("a", "cached", { toolCount: 1 })).toBe("Ready, 1 tool");
  expect(text("a", "not-connected")).toBe("Not connected yet");
  expect(text("a", "needs-auth")).toBe("Sign-in needed");
  expect(text("a", "failed")).toBe("Failed");
  expect(text("a", "blocked", { reason: "Not trusted" })).toBe("Not trusted");
  expect(text("a", "blocked")).toBe("Blocked");
  const change = (enabled: boolean) => ({ name: "a", enabled });
  expect(serverStateText(server("a", "disabled"), change(true))).toBe(
    "Off, on after apply",
  );
  expect(serverStateText(server("a", "connected"), change(false))).toBe(
    "Connected, off after apply",
  );
});

it("counts servers that are on and those with a problem", () => {
  const statuses = [
    "connected",
    "failed",
    "needs-auth",
    "disabled",
    "blocked",
  ] as const;
  expect(
    serverCounts(statuses.map((status) => server(status, status))),
  ).toEqual({ on: 3, total: 5, failed: 1, needsAuth: 1 });
});

it("applies nothing while Pi or a sequence of specs works", () => {
  const sequence = (kind: string, status: string) => {
    const run = parseSequence([
      JSON.stringify({ id: "r", kind, template: "t", status, steps: [] }),
    ]);
    if (!run) throw new Error("malformed run");
    return [{ kind: "sequence" as const, id: 1, run }];
  };
  const blocker = (
    status: "idle" | "running",
    items: ReturnType<typeof sequence> = [],
    changes = 1,
  ) => applyBlocker({ status, items }, changes);
  expect(blocker("idle")).toBeNull();
  expect(blocker("idle", [], 0)).toBe("No changes to apply.");
  expect(blocker("running")).toContain("Pi is working");
  expect(blocker("idle", sequence("specs", "running"))).toContain(
    "A sequence is running",
  );
  expect(blocker("idle", sequence("specs", "completed"))).toBeNull();
  expect(blocker("idle", sequence("lanes", "running"))).toBeNull();
});

it("opens the menu only for the bare commands", () => {
  for (const text of ["/mcp", "/mcp-settings", "/mcp-adapter "]) {
    expect(opensMcpMenu(text)).toBe(true);
  }
  for (const text of ["/mcp-adapter status", "/mcp-other", "mcp", "/mcps"]) {
    expect(opensMcpMenu(text)).toBe(false);
  }
});
