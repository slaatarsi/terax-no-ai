import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PiClient } from "./client";

type FakeChannel = { onmessage: (value: unknown) => void };

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  Channel: class {
    onmessage = () => {};
  },
}));
vi.mock("@/modules/workspace", () => ({
  currentWorkspaceEnv: () => ({ kind: "local" }),
}));

const config = {
  profile: null,
  sessionId: null,
  cwd: "C:/work",
  spaceId: "s1",
};
const callbacks = { onEvent: vi.fn(), onExit: vi.fn() };

let resolveSpawn: (id: number) => void;
let rejectSpawn: (error: unknown) => void;

const calls = (command: string) =>
  mocks.invoke.mock.calls.filter((c) => c[0] === command).map((c) => c[1]);
const channel = (name: "onMessage" | "onExit") =>
  calls("pi_rpc_spawn")[0][name] as FakeChannel;
const emitText = (text: string) =>
  channel("onMessage").onmessage(new TextEncoder().encode(text).buffer);
const emit = (record: object) => emitText(JSON.stringify(record));
const sent = () =>
  calls("pi_rpc_send").map((args) => JSON.parse(args.message as string));

async function startedClient() {
  const client = new PiClient(callbacks);
  const started = client.start(config);
  resolveSpawn(7);
  await started;
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invoke.mockImplementation((command: string) =>
    command === "pi_rpc_spawn"
      ? new Promise((resolve, reject) => {
          resolveSpawn = resolve;
          rejectSpawn = reject;
        })
      : Promise.resolve(),
  );
});
afterEach(() => vi.restoreAllMocks());

it("spawns with the agreed arguments", async () => {
  await startedClient();
  expect(calls("pi_rpc_spawn")[0]).toMatchObject({
    ...config,
    workspace: { kind: "local" },
    extensionScreens: true,
  });
});

it("delivers events that arrive before the spawn returns", async () => {
  const client = new PiClient(callbacks);
  const started = client.start(config);
  emit({ type: "agent_start" });
  expect(callbacks.onEvent).toHaveBeenCalledWith({ type: "agent_start" });
  resolveSpawn(7);
  await started;
});

it("matches out-of-order responses by ID", async () => {
  const client = await startedClient();
  const state = client.request({ type: "get_state" });
  const messages = client.request({ type: "get_messages" });
  await vi.waitFor(() => expect(sent()).toHaveLength(2));
  const [first, second] = sent();
  expect(calls("pi_rpc_send")[0].id).toBe(7);

  emit({
    type: "response",
    id: second.id,
    command: "get_messages",
    success: true,
    data: { messages: [] },
  });
  emit({
    type: "response",
    id: first.id,
    command: "get_state",
    success: true,
    data: { sessionId: "s1" },
  });
  await expect(messages).resolves.toEqual({ messages: [] });
  await expect(state).resolves.toEqual({ sessionId: "s1" });
  expect(callbacks.onEvent).toHaveBeenCalledTimes(2);
});

it("rejects a request when Pi reports a failure", async () => {
  const client = await startedClient();
  const request = client.request({ type: "prompt", message: "hi" });
  await vi.waitFor(() => expect(sent()).toHaveLength(1));
  emit({
    type: "response",
    id: sent()[0].id,
    command: "prompt",
    success: false,
    error: "no model selected",
  });
  await expect(request).rejects.toThrow("no model selected");
});

it("rejects a request that cannot be sent", async () => {
  const client = await startedClient();
  mocks.invoke.mockRejectedValue("pipe closed");
  await expect(client.request({ type: "abort" })).rejects.toThrow(
    "pipe closed",
  );
});

it("rejects pending and later requests after an exit", async () => {
  const client = await startedClient();
  const pending = client.request({ type: "abort" });
  const info = { code: 3, stderrTail: "boom" };
  channel("onExit").onmessage(info);
  await expect(pending).rejects.toThrow("code 3");
  await expect(client.request({ type: "abort" })).rejects.toThrow("code 3");
  expect(callbacks.onExit).toHaveBeenCalledWith(info);

  client.close();
  await Promise.resolve();
  expect(calls("pi_rpc_kill")).toHaveLength(0);
});

it("kills the process when closed while the spawn is pending", async () => {
  const client = new PiClient(callbacks);
  const started = client.start(config);
  const pending = client.request({ type: "get_state" });
  client.close();
  await expect(pending).rejects.toThrow("closed");
  expect(calls("pi_rpc_kill")).toHaveLength(0);

  resolveSpawn(9);
  await started;
  await vi.waitFor(() => expect(calls("pi_rpc_kill")).toEqual([{ id: 9 }]));
  expect(calls("pi_rpc_send")).toHaveLength(0);

  emit({ type: "agent_start" });
  channel("onExit").onmessage({ code: 0, stderrTail: "" });
  expect(callbacks.onEvent).not.toHaveBeenCalled();
  expect(callbacks.onExit).not.toHaveBeenCalled();
});

it("reports a failed spawn and rejects waiting requests", async () => {
  const client = new PiClient(callbacks);
  const started = client.start(config);
  const pending = client.request({ type: "get_state" });
  rejectSpawn("pi not found");
  await expect(started).rejects.toBe("pi not found");
  await expect(pending).rejects.toThrow("pi not found");
});

it("skips a malformed record without logging its content", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await startedClient();
  emitText('{"type":"secret');
  emitText('["secret"]');
  emit({ type: "agent_start" });
  expect(warn).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
  expect(callbacks.onEvent).toHaveBeenCalledTimes(1);
});

it("answers an extension dialog", async () => {
  const client = await startedClient();
  await client.respondToUi({ id: "d1", confirmed: true });
  expect(sent()).toEqual([
    { type: "extension_ui_response", id: "d1", confirmed: true },
  ]);
});
