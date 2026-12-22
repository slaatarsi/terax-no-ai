import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createEventBatcher } from "./eventBatcher";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const start = { type: "agent_start" } as const;
const settled = { type: "agent_settled", aborted: false } as const;
const exit = { type: "client_exit", code: 0, stderrTail: "" } as const;

it("groups events and flushes them at most every 32 ms", () => {
  const onFlush = vi.fn();
  const batcher = createEventBatcher(onFlush);
  batcher.push(start);
  vi.advanceTimersByTime(20);
  batcher.push(settled);
  expect(onFlush).not.toHaveBeenCalled();
  vi.advanceTimersByTime(12);
  expect(onFlush.mock.calls).toEqual([[[start, settled]]]);

  batcher.push(start);
  vi.advanceTimersByTime(31);
  expect(onFlush).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(onFlush).toHaveBeenCalledTimes(2);
});

it("flushes immediately on exit, and only once", () => {
  const onFlush = vi.fn();
  const batcher = createEventBatcher(onFlush);
  batcher.push(start);
  batcher.push(exit);
  expect(onFlush.mock.calls).toEqual([[[start, exit]]]);
  vi.runAllTimers();
  expect(onFlush).toHaveBeenCalledTimes(1);
});

it("drops queued events when disposed", () => {
  const onFlush = vi.fn();
  const batcher = createEventBatcher(onFlush);
  batcher.push(start);
  batcher.dispose();
  vi.runAllTimers();
  expect(onFlush).not.toHaveBeenCalled();
});
