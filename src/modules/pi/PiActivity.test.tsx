import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { type PiActivityStep, PiExpandWorkContext } from "./lib/activity";
import type { PiToolRun } from "./lib/conversation";
import { PiActivity } from "./PiActivity";
import { PiToolRow } from "./PiToolRow";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: vi.fn() }));

function step(
  id: string,
  name: string,
  args: unknown,
  patch: Partial<PiToolRun> = {},
): PiActivityStep & { run: PiToolRun } {
  return {
    type: "tool",
    id,
    name,
    args,
    pending: false,
    run: {
      id,
      name,
      args,
      running: false,
      partialResult: null,
      result: { content: [{ type: "text", text: `output of ${name}` }] },
      isError: false,
      durationMs: 1,
      ...patch,
    },
  } as PiActivityStep & { run: PiToolRun };
}
const clean = (html: string) => html.replace(/<!-- -->/g, "");

function render(steps: PiActivityStep[], { expanded = false, active = false }) {
  return clean(
    renderToString(
      <PiExpandWorkContext value={expanded}>
        <PiActivity type="activity" id="1" steps={steps} active={active} />
      </PiExpandWorkContext>,
    ),
  );
}

const thought: PiActivityStep = {
  type: "thinking",
  id: "0",
  text: "secret reasoning",
};
const edits = ["C:\\work\\one.ts", "src/two.ts", "3", "4", "5", "6", "7"].map(
  (path) => step(path, "edit", { path }),
);

it("is one closed line without the details", () => {
  const html = render([thought, step("1", "bash", { command: "ls" })], {});
  expect(html).toContain("Ran 1 command");
  expect(html).toContain('aria-expanded="false"');
  expect(html).not.toContain("secret reasoning");
  expect(html).not.toContain("output of bash");
  expect(html).not.toContain("failed");
});

it("shows the images of a closed line", () => {
  const image = { type: "image" as const, data: "QUJD", mimeType: "image/png" };
  const read = step(
    "1",
    "read",
    { path: "shot.png" },
    { result: { content: [image] } },
  );
  const html = render([thought, read], {});
  expect(html).toContain('src="data:image/png;base64,QUJD"');
  expect(html).toContain('aria-label="Enlarge ');
  expect(html).toContain('alt="shot.png"');
  const all = render([read], { expanded: true });
  expect(all.match(/<img/g)).toHaveLength(1);
  expect(all).not.toContain("No output");
});

it("links the changed files once the work is over", () => {
  const html = render(edits, {});
  expect(html).toContain('title="C:\\work\\one.ts"');
  expect(html).toContain(">one.ts</button>");
  expect(html).toContain(">two.ts</button>");
  expect(html).toContain(">5</button>");
  expect(html).not.toContain(">6</button>");
  expect(html).toContain("+2 more");
  expect(render(edits, { active: true })).not.toContain("Changed files");
});

it("shows failures below the closed line", () => {
  const fails = [1, 2, 3, 4, 5].map((n) =>
    step(
      `${n}`,
      "bash",
      { command: `cmd ${n}` },
      {
        isError: true,
        result: { content: [{ type: "text", text: `first ${n}\nlast ${n}` }] },
      },
    ),
  );
  const html = render(fails, {});
  expect(html).toContain('aria-label="Failed"');
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain(">last 3<");
  expect(html).not.toContain(">last 4<");
  expect(html).not.toContain("first 1");
  expect(html).toContain("+2 more");
  expect(html).toContain(">5ms<");
  const running = render(fails, { active: true });
  expect(running).toContain('aria-label="Running"');
  expect(running).not.toContain("Failed calls");
});

it("counts failed calls on the closed line", () => {
  const html = render(
    [edits[0], step("1", "bash", { command: "x" }, { isError: true })],
    {},
  );
  expect(html).toContain("1 failed");
  expect(html).toContain('aria-label="Failed calls"');
  expect(html).toContain("output of bash");
  expect(html).not.toContain('aria-label="Error"');
});

it("opens the row of a failed call only", () => {
  const row = (isError: boolean) => {
    const { run } = step("1", "bash", { command: "x" }, { isError });
    return renderToString(
      <PiToolRow
        name="bash"
        args={run.args}
        run={run}
        pending={false}
        open={false}
      />,
    );
  };
  expect(row(true)).toContain("output of bash");
  expect(row(false)).not.toContain("output of bash");
});

it("shows every step with its details when all work is shown", () => {
  const html = render(
    [
      thought,
      ...["read", "write", "edit", "bash", "web_search"].map((name) =>
        step(name, name, {}),
      ),
    ],
    { expanded: true },
  );
  expect(html).toContain("secret reasoning");
  for (const name of ["read", "write", "edit", "bash"]) {
    expect(html).toContain(`output of ${name}`);
  }
  expect(html).not.toContain("output of web_search");
  expect(html).not.toContain("other call");
});

it("shows tool output as plain text", () => {
  const html = render(
    [
      step(
        "1",
        "bash",
        { command: "x" },
        {
          isError: true,
          result: {
            content: [
              { type: "text", text: "<script>alert(1)</script><b>x</b>" },
            ],
          },
        },
      ),
    ],
    { expanded: true },
  );
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;&lt;b&gt;x");
  expect(html).not.toContain("<script>");
  expect(html).toContain('aria-label="Command"');
});
