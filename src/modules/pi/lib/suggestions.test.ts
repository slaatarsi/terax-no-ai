import { expect, it } from "vitest";
import {
  acceptSuggestion,
  fileLookup,
  fileSuggestion,
  findToken,
  suggestCommands,
  suggestModels,
} from "./suggestions";

const at = (text: string) => findToken(text, text.length);

it("finds a command only at the start of the prompt", () => {
  expect(at("/")).toEqual({ kind: "command", query: "", from: 0, to: 1 });
  expect(at("/skill:sh")).toMatchObject({ kind: "command", query: "skill:sh" });
  expect(at("/run now")).toBeNull();
  expect(at("see /run")).toBeNull();
});

it("finds a model after /model", () => {
  expect(at("/model op")).toEqual({
    kind: "model",
    query: "op",
    from: 7,
    to: 9,
  });
});

it("finds a file reference at the cursor", () => {
  expect(at("read @src/ma")).toEqual({
    kind: "file",
    query: "src/ma",
    from: 5,
    to: 12,
  });
  expect(findToken("@a and more", 2)).toMatchObject({ query: "a", to: 2 });
  expect(at("/run @src\\app")).toMatchObject({ query: "src/app" });
  expect(at("me@example.com")).toBeNull();
  expect(at("@a.ts done")).toBeNull();
});

it("replaces the closing quote of a quoted folder", () => {
  const folder = fileSuggestion("my docs", true);
  const token = findToken("@my", 3);
  if (!token) throw new Error("no token");
  const first = acceptSuggestion("@my", token, folder);
  expect(first).toEqual({ draft: '@"my docs/"', cursor: 10 });

  const inside = findToken(first.draft, first.cursor);
  if (!inside) throw new Error("no token");
  expect(inside.query).toBe("my docs/");
  expect(
    acceptSuggestion(
      first.draft,
      inside,
      fileSuggestion("my docs/a.md", false),
    ),
  ).toEqual({ draft: '@"my docs/a.md" ', cursor: 16 });
});

it("lists folders and searches for everything else", () => {
  expect(fileLookup("")).toEqual({ list: "", prefix: "" });
  expect(fileLookup("src/")).toEqual({ list: "src/", prefix: "" });
  expect(fileLookup("src/ma")).toEqual({ search: "src/ma" });
  expect(fileLookup("../ot")).toEqual({ list: "../", prefix: "ot" });
  expect(fileLookup("C:/Us")).toEqual({ list: "C:/", prefix: "Us" });
});

it("ranks an exact command first and finds skills by their own name", () => {
  const commands = [
    { name: "mcp-settings", source: "extension" as const },
    { name: "mcp", source: "extension" as const },
    { name: "skill:shadcn", description: "UI", source: "skill" as const },
    { name: "new", description: "not this one", source: "prompt" as const },
  ];
  const labels = (query: string) =>
    suggestCommands(commands, query).map(({ label }) => label);
  expect(labels("mcp")).toEqual(["/mcp", "/mcp-settings"]);
  expect(labels("shad")).toEqual(["/skill:shadcn"]);
  expect(labels("").filter((label) => label === "/new")).toHaveLength(1);
  expect(labels("zzz")).toEqual([]);
});

it("suggests models by name and inserts provider and ID", () => {
  const models = [
    { provider: "anthropic", id: "claude-x", name: "Claude X" },
    { provider: "router", id: "org/other" },
  ];
  expect(suggestModels(models, "claude x")).toMatchObject([
    { label: "Claude X", insert: "anthropic/claude-x" },
  ]);
  expect(suggestModels(models, "org")).toMatchObject([
    { insert: "router/org/other" },
  ]);
});
