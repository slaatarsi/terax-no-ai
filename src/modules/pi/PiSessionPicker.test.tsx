import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PiSessionPickerView } from "./PiSessionPicker";

function render(over: Partial<ComponentProps<typeof PiSessionPickerView>>) {
  return renderToString(
    <PiSessionPickerView
      sessions={null}
      error={null}
      query=""
      onQueryChange={vi.fn()}
      onSelect={vi.fn()}
      {...over}
    />,
  );
}

const sessions = [
  {
    id: "a",
    name: "Login bug",
    firstPrompt: null,
    modifiedMs: Date.now() - 2 * 3_600_000 - 1_000,
  },
  { id: "b", name: null, firstPrompt: null, modifiedMs: Date.now() },
];

it("shows that sessions are loading", () => {
  expect(render({})).toContain("Loading sessions...");
});

it("shows that the folder has no sessions", () => {
  const html = render({ sessions: [] });
  expect(html).toContain("No Pi sessions in this folder");
  expect(html).not.toContain("Loading");
});

it("shows why the list failed", () => {
  const html = render({ error: "no access" });
  expect(html).toContain('role="alert"');
  expect(html).toContain("no access");
  expect(html).not.toContain("Loading");
});

it("lists sessions with their age and applies the search", () => {
  const all = render({ sessions });
  for (const text of ["Login bug", "2 hours ago", "Untitled session"]) {
    expect(all).toContain(text);
  }
  const found = render({ sessions, query: "login" });
  expect(found).toContain("Login bug");
  expect(found).not.toContain("Untitled session");
  expect(render({ sessions, query: "zzz" })).toContain("No matching sessions");
});
