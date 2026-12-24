import type { PiModel } from "./protocol";
import type { PiRequest } from "./view";

/** Widget and command of `src-tauri/pi-host/terax-host.ts`. */
export const MODELS_KEY = "terax:models";

export type PiModelOption = PiModel & {
  scoped: boolean;
  /** Null when the model follows Pi's general default. */
  defaultLevel: string | null;
};

export type PiModelOptions = {
  /** Every available model, the scoped ones first. */
  models: PiModelOption[];
  /** As `modelKey`. */
  defaultModel: string | null;
  defaultLevel: string | null;
};

export function modelKey({ provider, id }: PiModel): string {
  return `${provider}/${id}`;
}

export function modelName({ id, name }: PiModel): string {
  return name ?? id;
}

export function parseModelOptions(
  lines: string[] | undefined,
): PiModelOptions | null {
  try {
    const value = JSON.parse(lines?.[0] ?? "") as PiModelOptions;
    return {
      models: value.models.map((model) => ({
        ...model,
        scoped: model.scoped === true,
        defaultLevel: model.defaultLevel ?? null,
      })),
      defaultModel: value.defaultModel ?? null,
      defaultLevel: value.defaultLevel ?? null,
    };
  } catch {
    return null;
  }
}

/** The models to choose from: without a scope Pi offers all of them. */
export function selectableModels({ models }: PiModelOptions): PiModelOption[] {
  const scoped = models.filter((model) => model.scoped);
  return scoped.length > 0 ? scoped : models;
}

export type PiModelGroup = { provider: string; models: PiModelOption[] };

/** The models that match every word of the query, by provider, in their order. */
export function groupModels(
  models: PiModelOption[],
  query: string,
): PiModelGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, PiModelOption[]>();
  for (const model of models) {
    const text = `${modelKey(model)} ${modelName(model)}`.toLowerCase();
    if (!words.every((word) => text.includes(word))) continue;
    const group = groups.get(model.provider);
    if (group) group.push(model);
    else groups.set(model.provider, [model]);
  }
  return [...groups].map(([provider, models]) => ({ provider, models }));
}

export type PiModelsChange = {
  defaultModel?: { provider: string; id: string };
  /** Null removes the model's own default. */
  effort?: { provider: string; id: string; level: string | null };
  scope?: { provider: string; id: string; scoped: boolean };
};

/** Pi answers with the `MODELS_KEY` widget. */
export async function requestModelOptions(
  request: PiRequest,
  change: PiModelsChange = {},
): Promise<void> {
  await request({
    type: "prompt",
    message: `/${MODELS_KEY} ${JSON.stringify(change)}`,
  });
}

export async function selectModel(
  request: PiRequest,
  model: PiModelOption,
  generalLevel: string | null,
): Promise<void> {
  await request({
    type: "set_model",
    provider: model.provider,
    modelId: model.id,
  });
  // A running Pi keeps the defaults it read at its start, not the changed ones.
  const level = model.defaultLevel ?? generalLevel;
  if (level) await request({ type: "set_thinking_level", level });
  await request({ type: "get_state" });
}
