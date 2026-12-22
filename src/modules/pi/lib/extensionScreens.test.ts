import { expect, it, vi } from "vitest";
import { createScreenTracker, type PiScreen } from "./extensionScreens";
import type { PiRecord } from "./protocol";

const widget = (...widgetLines: string[]): PiRecord => ({
  type: "extension_ui_request",
  id: "w",
  method: "setWidget",
  widgetKey: "terax:screen",
  widgetLines,
});
const event = (message: object) => widget(JSON.stringify(message));
const request = (screen: number, id: string): PiRecord => ({
  type: "extension_ui_request",
  id,
  method: "input",
  title: `terax:screen:${screen}`,
});
const newSession = (cancelled: boolean): PiRecord => ({
  type: "response",
  command: "new_session",
  success: true,
  data: { cancelled },
});

function setup(...ids: number[]) {
  let screens: PiScreen[] = [];
  const sent: { id: string; messages: unknown }[] = [];
  const tracker = createScreenTracker(
    (response) => {
      if (!("value" in response)) throw new Error("Expected a value");
      sent.push({ id: response.id, messages: JSON.parse(response.value) });
    },
    (next) => {
      screens = next;
    },
  );
  const open = (id: number) =>
    tracker.onEvent(event({ id, type: "open", overlay: false }));
  ids.forEach(open);
  return {
    tracker,
    sent,
    open,
    ids: () => screens.map(({ id }) => id),
    screen: (id: number) => screens.find((s) => s.id === id) as PiScreen,
  };
}

it("opens a screen, delivers its output in order and closes it", () => {
  const { tracker, ids, screen } = setup(1);
  expect(ids()).toEqual([1]);
  const data = (text: string) =>
    tracker.onEvent(event({ id: 1, type: "data", data: text }));
  const write = vi.fn();
  data("\x1b[31mearly");
  data("early 2");
  const unsubscribe = screen(1).subscribe(write);
  data("late");
  expect(write.mock.calls).toEqual([["\x1b[31mearly"], ["early 2"], ["late"]]);
  unsubscribe();
  data("unseen");
  expect(write).toHaveBeenCalledTimes(3);
  tracker.onEvent(event({ id: 1, type: "close" }));
  expect(ids()).toEqual([]);
});

it("sends waiting messages in one answer once Pi asks", () => {
  const { tracker, sent, screen } = setup(1);
  screen(1).resize(80, 20);
  screen(1).input("a");
  screen(1).resize(90, 30);
  screen(1).input("b");
  expect(sent).toEqual([]);
  tracker.onEvent(request(1, "r1"));
  expect(sent).toEqual([
    {
      id: "r1",
      messages: [
        { type: "input", data: "a" },
        { type: "resize", cols: 90, rows: 30 },
        { type: "input", data: "b" },
      ],
    },
  ]);
  screen(1).input("c");
  expect(sent).toHaveLength(1);
  tracker.onEvent(request(1, "r2"));
  tracker.onEvent(request(1, "r3"));
  screen(1).input("d");
  expect(sent.slice(1)).toEqual([
    { id: "r2", messages: [{ type: "input", data: "c" }] },
    { id: "r3", messages: [{ type: "input", data: "d" }] },
  ]);
});

it("hides a screen the user closes, even if the extension does not react", () => {
  const { tracker, sent, ids, screen } = setup(1);
  const { close, input } = screen(1);
  close();
  close();
  input("x");
  expect(ids()).toEqual([]);
  tracker.onEvent(request(1, "r1"));
  tracker.onEvent(request(1, "r2"));
  expect(sent).toEqual([{ id: "r1", messages: [{ type: "close" }] }]);
});

it("keeps two screens apart and in order", () => {
  const { tracker, sent, ids, screen } = setup(2, 1);
  expect(ids()).toEqual([2, 1]);
  const kept = screen(2);
  const closed = screen(1);
  const writes = [vi.fn(), vi.fn()];
  kept.subscribe(writes[0]);
  closed.subscribe(writes[1]);
  tracker.onEvent(event({ id: 2, type: "data", data: "two" }));
  expect(writes[0]).toHaveBeenCalledWith("two");
  expect(writes[1]).not.toHaveBeenCalled();
  tracker.onEvent(request(2, "r2"));
  tracker.onEvent(request(1, "r1"));
  tracker.onEvent(event({ id: 1, type: "close" }));
  closed.input("too late");
  kept.input("x");
  expect(ids()).toEqual([2]);
  expect(screen(2)).toBe(kept);
  expect(sent).toEqual([
    { id: "r2", messages: [{ type: "input", data: "x" }] },
  ]);
});

it("takes out malformed records and unknown IDs without an effect", () => {
  const { tracker, sent, ids } = setup(1);
  for (const record of [
    widget(),
    widget("{"),
    widget("null"),
    event({ id: "2", type: "open" }),
    event({ id: 1, type: "data", data: 5 }),
    event({ id: 1, type: "other" }),
    event({ id: 9, type: "data", data: "x" }),
    event({ id: 9, type: "close" }),
    { ...widget(), widgetLines: undefined } as PiRecord,
    request(9, "r9"),
  ])
    expect(tracker.onEvent(record)).toBe(true);
  expect(ids()).toEqual([1]);
  expect(sent).toEqual([]);
});

it("leaves other records to the dialogs and the conversation", () => {
  const { tracker } = setup(1);
  const base = { type: "extension_ui_request" as const, id: "a" };
  for (const record of [
    { ...base, method: "input", title: "Name?" },
    { ...base, method: "confirm", title: "terax:screen:1", message: "" },
    { ...base, method: "setWidget", widgetKey: "other", widgetLines: ["{}"] },
    { type: "agent_start" },
    newSession(false),
  ] satisfies PiRecord[])
    expect(tracker.onEvent(record)).toBe(false);
});

it("clears every screen on exit", () => {
  const { tracker, sent, ids, screen } = setup(1, 2);
  const { input } = screen(1);
  tracker.onEvent(request(1, "r1"));
  tracker.clear();
  input("x");
  expect(ids()).toEqual([]);
  expect(sent).toEqual([]);
});

it("clears the old screens on a new session, not those it opened", () => {
  const { tracker, ids, open } = setup(1);
  tracker.beforeNewSession();
  tracker.onEvent(newSession(true));
  expect(ids()).toEqual([1]);
  tracker.beforeNewSession();
  open(2);
  tracker.onEvent(newSession(false));
  expect(ids()).toEqual([2]);
});
