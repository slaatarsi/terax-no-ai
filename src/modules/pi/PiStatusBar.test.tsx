import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { initialConversation, type PiConversation } from "./lib/conversation";
import { contextFigures } from "./lib/view";
import { PiSessionDetails, PiStatusBar } from "./PiStatusBar";

const clean = (html: string) => html.replace(/<!-- -->/g, "");
const words = (html: string) =>
  clean(html)
    .replace(/<[^>]*>/g, "|")
    .replace(/\|+/g, "|");

function bar(
  conversation: Partial<PiConversation>,
  profile: string | null = null,
  failed = false,
) {
  return renderToString(
    <PiStatusBar
      conversation={{ ...initialConversation, ...conversation }}
      profile={profile}
      failed={failed}
      busy={conversation.status === "running"}
      visible
      mcpMenu={null}
    />,
  );
}

const stats = (
  tokens: number | null,
  percent: number | null,
): NonNullable<PiConversation["stats"]> => ({
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  cost: 0,
  contextUsage: { tokens, contextWindow: 200_000, percent },
});

it("names the state, the profile and the account", () => {
  expect(words(bar({}))).toBe("|Starting|pi|");
  expect(words(bar({}, null, true))).toBe("|Exited|pi|");
  const statusTexts = { account: "acct: perso" };
  expect(words(bar({ status: "running", statusTexts }, "work"))).toBe(
    "|Working|work · perso|",
  );
  expect(words(bar({ status: "idle", statusTexts }))).toBe("|Ready|perso|");
});

it("shows the context as a number, with the level and full figures in its name", () => {
  const html = clean(bar({ status: "idle", stats: stats(189_900, 94.95) }));
  expect(html).toContain(
    'aria-label="Context used: 189,900 (95.0%) of 200,000 tokens, critical"',
  );
  expect(html).toContain("94%");
  expect(words(bar({ status: "idle", stats: stats(null, null) }))).toContain(
    "|?|",
  );
});

it("keeps only a high quota out of the popover", () => {
  const statusTexts = { "0-claude-max": "5h 18% · wk 92%", odd: "95% left" };
  const text = words(bar({ status: "idle", statusTexts }));
  expect(text).toContain("|wk |92%| (critical)|");
  expect(text).not.toContain("5h");
  expect(text).not.toContain("95% left");
  expect(clean(bar({ statusTexts }))).toContain('aria-label="Session details"');
});

it("lists all figures and unknown extensions in the popover", () => {
  const html = renderToString(
    <PiSessionDetails
      context={contextFigures(stats(144_000, 72))?.parts ?? []}
      usage={[{ label: "Cost at API prices", text: "$1.284" }]}
      texts={[
        ["0-claude-max", "5h 75% · wk 92%"],
        ["never-seen", "some text"],
      ]}
    />,
  );
  expect(words(html)).toBe(
    "|Context|Used|144,000 (72.0%)|Capacity|200,000|Remaining|56,000|" +
      "Usage|Cost at API prices|$1.284|" +
      "Extensions|0-claude-max|5h |75%| (high)| · wk |92%| (critical)|never-seen|some text|",
  );
});

it("leaves out the sections and figures it does not know", () => {
  const html = renderToString(
    <PiSessionDetails
      context={contextFigures(stats(null, null))?.parts ?? []}
      usage={[]}
      texts={[]}
    />,
  );
  expect(words(html)).toBe(
    "|Context|Used|Unknown until the next reply|Capacity|200,000|",
  );
});
