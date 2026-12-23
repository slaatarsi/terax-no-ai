import { expect, it, vi } from "vitest";
import { initialConversation, reduceConversation } from "./conversation";
import {
  type PiModelOptions,
  requestModelOptions,
  selectableModels,
  selectModel,
} from "./modelOptions";
import { suggestCommands } from "./suggestions";
import type { PiRequest } from "./view";

const report = (line: string, from = initialConversation) =>
  reduceConversation(from, {
    type: "extension_ui_request",
    id: "u",
    method: "setWidget",
    widgetKey: "terax:models",
    widgetLines: [line],
  });

it("reads the models the helper reports, without showing a widget", () => {
  const state = report(
    '{"models":[{"provider":"p","id":"a"},{"provider":"p","id":"b","name":"B","scoped":true,"defaultLevel":"high"}],"defaultModel":"p/b"}',
  );
  expect(state.widgets).toEqual({});
  expect(state.modelOptions).toEqual({
    models: [
      { provider: "p", id: "a", scoped: false, defaultLevel: null },
      { provider: "p", id: "b", name: "B", scoped: true, defaultLevel: "high" },
    ],
    defaultModel: "p/b",
    defaultLevel: null,
  });
  expect(report("{}", state)).toBe(state);
});

it("offers the scoped models, or all of them without a scope", () => {
  const ids = (scopes: boolean[]) =>
    selectableModels({
      models: scopes.map((scoped, i) => ({
        provider: "p",
        id: `${i}`,
        scoped,
      })),
    } as PiModelOptions).map(({ id }) => id);
  expect(ids([true, false])).toEqual(["0"]);
  expect(ids([false, false])).toEqual(["0", "1"]);
});

it("applies the default effort of a chosen model, or else the general one", async () => {
  const request = vi.fn().mockResolvedValue(undefined);
  const model = { provider: "p", id: "x/y", scoped: true, defaultLevel: null };
  await selectModel(request as PiRequest, model, "low");
  await selectModel(
    request as PiRequest,
    { ...model, defaultLevel: "high" },
    "low",
  );
  const levels = request.mock.calls
    .map(([command]) => command)
    .filter(({ type }) => type === "set_thinking_level");
  expect(request).toHaveBeenCalledWith({
    type: "set_model",
    provider: "p",
    modelId: "x/y",
  });
  expect(levels.map(({ level }) => level)).toEqual(["low", "high"]);
});

it("changes defaults with a command that is never suggested", async () => {
  const request = vi.fn().mockResolvedValue(undefined);
  const effort = { provider: "p", id: "a", level: null };
  await requestModelOptions(request as PiRequest, { effort });
  expect(request).toHaveBeenCalledWith({
    type: "prompt",
    message: `/terax:models ${JSON.stringify({ effort })}`,
  });
  const command = { name: "terax:models", source: "extension" } as const;
  expect(suggestCommands([command], "terax")).toEqual([]);
});
