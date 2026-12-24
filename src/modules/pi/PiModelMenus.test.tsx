import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { initialConversation, type PiConversation } from "./lib/conversation";
import type { PiModelOption } from "./lib/modelOptions";
import { PiModelMenus, PiModelPicker } from "./PiModelMenus";

const option = (provider: string, id: string, name: string): PiModelOption => ({
  provider,
  id,
  name,
  scoped: false,
  defaultLevel: null,
});
const models = [
  option("openai", "gpt", "GPT"),
  option("anthropic", "opus", "Opus"),
];

const picker = (props: Partial<ComponentProps<typeof PiModelPicker>> = {}) =>
  renderToString(
    <PiModelPicker
      models={models}
      current={models[1]}
      defaultModel="openai/gpt"
      onSelect={vi.fn()}
      onUseByDefault={vi.fn()}
      onChooseScope={vi.fn()}
      {...props}
    />,
  ).replace(/<!-- -->/g, "");

/** The opening tag and content of the element that holds the text. */
const element = (html: string, tag: string, text: string) =>
  html
    .split(`<${tag} `)
    .slice(1)
    .find((part) => part.includes(text)) ?? "";

it("shows the models by provider and marks the current and default one", () => {
  const html = picker();
  expect(html).toContain('placeholder="Search models"');
  expect(html).toMatch(/>openai<.*>GPT<.*>anthropic<.*>Opus</s);
  const options = html.split('role="option"').length - 1;
  expect(options).toBe(2);
  expect(html.split('aria-checked="true"').length - 1).toBe(1);
  expect(element(html, "div", 'title="anthropic/opus"')).toContain(
    'aria-checked="true"',
  );
  expect(html).toMatch(/>GPT<\/span><span[^>]*>Default</);
  expect(html).toContain("Choose scoped models…");
});

it("disables the default action once the model is the default", () => {
  const action = (html: string) => element(html, "button", "by default");
  expect(action(picker())).toContain("Use Opus by default");
  expect(action(picker())).toContain('aria-disabled="false"');
  expect(action(picker({ defaultModel: "anthropic/opus" }))).toContain(
    'aria-disabled="true"',
  );
});

it("says when no model matches and keeps the actions", () => {
  const html = picker({ models: [] });
  expect(html).toContain("No models found.");
  expect(html).toContain("Use Opus by default");
});

it("disables the triggers until the options have arrived", () => {
  const trigger = (patch: Partial<PiConversation>) =>
    element(
      renderToString(
        <PiModelMenus
          conversation={{
            ...initialConversation,
            status: "idle",
            model: models[1],
            ...patch,
          }}
          onRequest={vi.fn()}
        />,
      ),
      "button",
      'aria-label="Model: Opus"',
    );
  const modelOptions = { models, defaultModel: null, defaultLevel: null };
  expect(trigger({})).toContain('disabled=""');
  expect(trigger({ modelOptions })).not.toContain('disabled=""');
  expect(trigger({ modelOptions, status: "starting" })).toContain(
    'disabled=""',
  );
});
