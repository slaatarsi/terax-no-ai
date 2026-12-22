import type { Tab } from "@/modules/tabs";
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import {
  filterSessions,
  findPiSessionTab,
  listPiSessions,
  type PiSavedSession,
  relativeTime,
  reportPiTabSession,
  sessionLabel,
} from "./sessions";

vi.mock("@/modules/workspace", () => ({
  currentWorkspaceEnv: () => ({ kind: "local" }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function session(over: Partial<PiSavedSession>): PiSavedSession {
  return { id: "s", name: null, firstPrompt: null, modifiedMs: 0, ...over };
}

function piTab(id: number, sessionId: string | null): Tab {
  return {
    id,
    kind: "pi",
    spaceId: "a",
    title: "Pi",
    cwd: "/p",
    profile: null,
    sessionId,
  };
}

it("asks for the sessions of the folder", async () => {
  const sessions = [session({ id: "a" })];
  vi.mocked(invoke).mockResolvedValueOnce(sessions);
  await expect(listPiSessions("/work")).resolves.toEqual(sessions);
  expect(invoke).toHaveBeenCalledWith("pi_list_sessions", {
    cwd: "/work",
    workspace: { kind: "local" },
  });
});

it("labels a session by name, then first prompt, then a fallback", () => {
  expect(sessionLabel(session({ name: "Fix", firstPrompt: "Hi" }))).toBe("Fix");
  expect(sessionLabel(session({ name: " ", firstPrompt: "Hi" }))).toBe("Hi");
  expect(sessionLabel(session({ firstPrompt: "" }))).toBe("Untitled session");
});

it("filters by every word of the name or first prompt", () => {
  const sessions = [
    session({ id: "a", name: "Login bug", firstPrompt: "Fix the form" }),
    session({ id: "b", firstPrompt: "Fix the build" }),
    session({ id: "c" }),
  ];
  const ids = (query: string) =>
    filterSessions(sessions, query).map(({ id }) => id);
  expect(ids(" ")).toEqual(["a", "b", "c"]);
  expect(ids("FIX")).toEqual(["a", "b"]);
  expect(ids("form login")).toEqual(["a"]);
  expect(ids("untitled")).toEqual(["c"]);
  expect(ids("nothing")).toEqual([]);
});

it("formats the age of a session", () => {
  const minute = 60_000;
  const day = 24 * 60 * minute;
  const now = 1_000 * day;
  const at = (age: number) => relativeTime(now - age, now);
  expect(at(-minute)).toBe("just now");
  expect(at(minute - 1)).toBe("just now");
  expect(at(minute)).toBe("1 minute ago");
  expect(at(5 * 60 * minute)).toBe("5 hours ago");
  expect(at(day)).toBe("1 day ago");
  expect(at(15 * day)).toBe("2 weeks ago");
  expect(at(65 * day)).toBe("2 months ago");
  expect(at(800 * day)).toBe("2 years ago");
});

it("finds the tab that already has a session open", () => {
  const tabs = [piTab(1, null), piTab(2, "resumed"), piTab(3, "old")];
  expect(findPiSessionTab(tabs, "resumed")).toBe(2);
  expect(findPiSessionTab(tabs, "started-new")).toBeUndefined();

  reportPiTabSession(1, "started-new");
  reportPiTabSession(3, "current");
  expect(findPiSessionTab(tabs, "started-new")).toBe(1);
  expect(findPiSessionTab(tabs, "current")).toBe(3);
  expect(findPiSessionTab(tabs, "old")).toBeUndefined();
  expect(findPiSessionTab(tabs.slice(1), "started-new")).toBeUndefined();
});
