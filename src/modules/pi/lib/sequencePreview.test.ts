import { describe, expect, it } from "vitest";
import { parseSequencePreview, runCommand } from "./sequencePreview";

const COMMAND = "/sequence /implement specs/ --parallel --dry-run";

const LANES = `Dry run \u2014 /implement --parallel would run:
4 lane(s) from main (4 at a time), one worktree + branch + PR each:
  1. docs/long-answer-2  [#12 #13]
       @specs/demo/01-long-answer.md
  2. chore/work-summary-2
       @specs/demo/02-work-summary.md
       @specs/demo/03-failed-call.md
  3. feat/live
       @specs/demo/04-live.md
  4. fix/retry
       @specs/demo/05-retry.md`;

const WARNINGS = `

Warnings:
  ! 29 uncommitted change(s) are NOT included (worktrees start from main): .pi/a: b.json, docs/x.md, \u2026
  ! main has 2 unpushed commit(s); they will appear in every lane PR`;

const ERRORS = `

Errors:
GitHub CLI (gh) is missing or not authenticated: run \`gh auth login\`
No \`origin\` remote: lanes cannot be pushed`;

const SPECS = `Dry run \u2014 /implement would run 2 specification(s), each in a fresh session:
   1. @specs/demo/01-long-answer.md
   2. @specs/my dir/02-work-summary.md`;

const NOTICE = "MCP: All 9 server(s) are disabled";

describe("parseSequencePreview", () => {
  it("reads lanes with issues", () => {
    expect(parseSequencePreview(COMMAND, LANES)).toEqual({
      kind: "lanes",
      template: "implement",
      base: "main",
      maxParallel: 4,
      lanes: [
        {
          branch: "docs/long-answer-2",
          issues: ["#12", "#13"],
          specs: ["@specs/demo/01-long-answer.md"],
        },
        {
          branch: "chore/work-summary-2",
          issues: [],
          specs: [
            "@specs/demo/02-work-summary.md",
            "@specs/demo/03-failed-call.md",
          ],
        },
        {
          branch: "feat/live",
          issues: [],
          specs: ["@specs/demo/04-live.md"],
        },
        {
          branch: "fix/retry",
          issues: [],
          specs: ["@specs/demo/05-retry.md"],
        },
      ],
      specs: [],
      warnings: [],
      errors: [],
      other: [],
    });
  });

  it("reads a sequential run, and keeps an appended notice", () => {
    expect(
      parseSequencePreview("/sequence /implement --dry-run specs/", SPECS),
    ).toEqual({
      kind: "specs",
      template: "implement",
      base: "",
      maxParallel: 1,
      lanes: [],
      specs: [
        "@specs/demo/01-long-answer.md",
        "@specs/my dir/02-work-summary.md",
      ],
      warnings: [],
      errors: [],
      other: [],
    });
    expect(parseSequencePreview(COMMAND, `${SPECS}\n${NOTICE}`)?.other).toEqual(
      [NOTICE],
    );
  });

  it("reads one lane", () => {
    const one = LANES.split("\n").slice(0, 4).join("\n").replace("4 l", "1 l");
    expect(parseSequencePreview(COMMAND, one)?.lanes).toHaveLength(1);
  });

  it("splits warnings, and separates errors and notices", () => {
    const warnings = [
      {
        text: "29 uncommitted change(s) are NOT included (worktrees start from main)",
        details: ".pi/a: b.json, docs/x.md, \u2026",
      },
      {
        text: "main has 2 unpushed commit(s); they will appear in every lane PR",
        details: null,
      },
    ];
    const errors = [
      "GitHub CLI (gh) is missing or not authenticated: run `gh auth login`",
      "No `origin` remote: lanes cannot be pushed",
    ];
    expect(
      parseSequencePreview(COMMAND, LANES + WARNINGS + ERRORS),
    ).toMatchObject({ warnings, errors, other: [] });
    expect(parseSequencePreview(COMMAND, LANES + ERRORS)).toMatchObject({
      warnings: [],
      errors,
    });
    expect(
      parseSequencePreview(COMMAND, `${LANES}${WARNINGS}\n${NOTICE}`),
    ).toMatchObject({ warnings, errors: [], other: [NOTICE] });
  });

  it.each([
    ["a wrong lane count", LANES.replace("4 lane", "5 lane")],
    ["a wrong spec count", SPECS.replace("run 2", "run 1")],
    ["a header alone", SPECS.split("\n")[0]],
    ["a lane without specs", LANES.split("\n").slice(0, -1).join("\n")],
    ["an unknown line before the warnings", `${LANES}\n${NOTICE}${WARNINGS}`],
    ["an unknown section", `${LANES}\n\nNotes:${WARNINGS}`],
    ["a shortened output", `${LANES}${WARNINGS}\n(output shortened)`],
    ["another text", NOTICE],
    ["no output", ""],
  ])("gives null for %s", (_, output) => {
    expect(parseSequencePreview(COMMAND, output)).toBeNull();
  });

  it.each([
    "/sequence-help --dry-run",
    "/other /implement specs/ --dry-run",
    "/sequence /implement specs/",
    '/sequence /implement "specs/my --dry-run dir"',
    "/sequence /implement specs/ --dry-run-later",
  ])("gives null for the command %s", (command) => {
    expect(parseSequencePreview(command, SPECS)).toBeNull();
  });
});

it.each([
  [COMMAND, "/sequence /implement specs/ --parallel"],
  ["/sequence /implement --dry-run specs/", "/sequence /implement specs/"],
  ["/sequence --dry-run /implement specs/", "/sequence /implement specs/"],
  [
    `/sequence /implement "my  dir/a.md" --dry-run 'b --dry-run c.md'`,
    `/sequence /implement "my  dir/a.md" 'b --dry-run c.md'`,
  ],
])("runs %s without the flag", (command, expected) => {
  expect(runCommand(command)).toBe(expected);
});
