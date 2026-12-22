import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/platform", () => ({ IS_WINDOWS: true }));

import {
  buildPiReference,
  choosePiTarget,
  nextPiState,
  type PiEvent,
  type PiState,
  waitUntil,
} from "./piSession";

const prompt: PiEvent = { type: "prompt" };
const title = (value: string): PiEvent => ({ type: "title", title: value });
const run = (...events: PiEvent[]) =>
  events.reduce<PiState>(nextPiState, "unknown");

describe("nextPiState", () => {
  it("starts on a Pi title", () => {
    expect(run(prompt, title("π - x"))).toBe("pi");
    expect(run(prompt, title("π - session - x"))).toBe("pi");
  });

  it("survives titles set by programs Pi runs", () => {
    expect(run(prompt, title("π - x"), title("npm view"))).toBe("pi");
  });

  it("ends at the next prompt", () => {
    expect(run(prompt, title("π - x"), title("npm view"), prompt)).toBe(
      "shell",
    );
  });

  it("never starts on other titles", () => {
    for (const other of ["vim", "npm view", "π", "x π - y", ""]) {
      expect(run(prompt, title(other))).toBe("shell");
    }
  });

  it("does not start in a shell that never reported a prompt", () => {
    expect(run(title("π - x"))).toBe("unknown");
  });
});

describe("choosePiTarget", () => {
  const choose = (activeLeafId: number | null, pi: number[]) =>
    choosePiTarget({
      activeLeafId,
      recentLeafIds: [9, 3, 2, 1],
      spaceLeafIds: [1, 2, 3],
      isRunningPi: (id) => pi.includes(id),
    });

  it("prefers the active leaf", () => {
    expect(choose(1, [1, 2, 3])).toBe(1);
  });

  it("falls back to the most recently active leaf running Pi", () => {
    expect(choose(1, [2])).toBe(2);
    expect(choose(null, [1, 2])).toBe(2);
  });

  it("ignores leaves in other spaces", () => {
    expect(choose(null, [9, 1])).toBe(1);
    expect(choose(null, [9])).toBeNull();
  });

  it("returns null when nothing runs Pi", () => {
    expect(choose(1, [])).toBeNull();
  });
});

describe("buildPiReference", () => {
  it("is relative inside Pi's folder and absolute outside it", () => {
    expect(buildPiReference("/app/src/a.ts", "/app")).toBe("src/a.ts ");
    expect(buildPiReference("/app/src/a.ts", "/app/")).toBe("src/a.ts ");
    expect(buildPiReference("/etc/hosts", "/app")).toBe("/etc/hosts ");
    expect(buildPiReference("/app", "/app")).toBe("/app ");
    expect(buildPiReference("/etc/hosts", "/")).toBe("etc/hosts ");
    expect(buildPiReference("/app/a.ts", null)).toBe("/app/a.ts ");
  });

  it("compares whole path segments", () => {
    expect(buildPiReference("/app2/x", "/app")).toBe("/app2/x ");
  });

  it("uses forward slashes and ignores case on Windows drives", () => {
    expect(buildPiReference("C:\\app\\src\\a.ts", "c:/App")).toBe("src/a.ts ");
    expect(buildPiReference("D:\\b.ts", "C:\\app")).toBe("D:/b.ts ");
    expect(buildPiReference("/App/a.ts", "/app")).toBe("/App/a.ts ");
  });

  it("appends one line or a range", () => {
    expect(buildPiReference("/app/a.ts", "/app", { first: 10, last: 10 })).toBe(
      "a.ts:10 ",
    );
    expect(buildPiReference("/app/a.ts", "/app", { first: 10, last: 20 })).toBe(
      "a.ts:10-20 ",
    );
  });

  it("quotes only the path", () => {
    expect(
      buildPiReference("/app/my file.ts", "/app", { first: 10, last: 20 }),
    ).toBe('"my file.ts":10-20 ');
  });

  it("never starts with @, which opens Pi's file search", () => {
    expect(buildPiReference("/app/@specs/a.md", "/app")).toBe("./@specs/a.md ");
  });

  it("refuses paths that could submit or escape the paste", () => {
    for (const bad of ["/app/a\rb", "/app/a\nb", "/app/a\x1b[201~b"]) {
      expect(buildPiReference(bad, "/app")).toBeNull();
    }
  });
});

describe("waitUntil", () => {
  it("resolves true once the condition holds and false on timeout", async () => {
    vi.useFakeTimers();
    try {
      let ready = false;
      const met = waitUntil(() => ready, 1_000);
      const missed = waitUntil(() => false, 1_000);
      await vi.advanceTimersByTimeAsync(100);
      ready = true;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await met).toBe(true);
      expect(await missed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
