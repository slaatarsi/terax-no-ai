import { expect, it, vi } from "vitest";
import { parseBuiltinCommand, runBuiltinCommand } from "./builtinCommands";
import type { PiConversation } from "./conversation";
import type { PiRequest } from "./view";

async function run(text: string, status: PiConversation["status"] = "idle") {
  const request = vi.fn().mockResolvedValue(undefined);
  const command = parseBuiltinCommand(text);
  if (!command) throw new Error("not a built-in command");
  await runBuiltinCommand(command, request as PiRequest, status);
  return request.mock.calls.map(([sent]) => sent);
}

it("leaves other prompts to Pi", () => {
  for (const text of ["/newer", "/run x", "new", "please /new"])
    expect(parseBuiltinCommand(text)).toBeNull();
});

it("sends the matching request", async () => {
  expect(await run("/new")).toEqual([
    { type: "new_session" },
    { type: "get_state" },
  ]);
  expect(await run("/compact")).toEqual([{ type: "compact" }]);
  expect(await run("/compact keep the plan")).toEqual([
    { type: "compact", customInstructions: "keep the plan" },
  ]);
  expect((await run("/name My work", "running"))[0]).toEqual({
    type: "set_session_name",
    name: "My work",
  });
  expect((await run("/model router/org/other "))[0]).toEqual({
    type: "set_model",
    provider: "router",
    modelId: "org/other",
  });
});

it("explains what is missing", async () => {
  await expect(run("/name")).rejects.toThrow("/name <session name>");
  await expect(run("/model")).rejects.toThrow("/model list");
  await expect(run("/new", "running")).rejects.toThrow("Stop Pi");
});
