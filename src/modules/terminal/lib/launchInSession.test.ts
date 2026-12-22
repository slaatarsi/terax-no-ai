import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { launchInSession } from "./launchInSession";

function deps(findLeafId: () => number | null, accepted = true) {
  return {
    findLeafId,
    whenReady: vi.fn(async () => {}),
    write: vi.fn(() => accepted),
  };
}

describe("launchInSession", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes the command and Enter once, only after the session is ready", async () => {
    let markReady = () => {};
    const d = deps(() => 7);
    d.whenReady.mockReturnValue(
      new Promise<void>((resolve) => {
        markReady = resolve;
      }),
    );

    const launch = launchInSession("pi --resume", d);
    await vi.advanceTimersByTimeAsync(100);
    expect(d.whenReady).toHaveBeenCalledWith(7);
    expect(d.write).not.toHaveBeenCalled();

    markReady();
    expect(await launch).toBe(7);
    expect(d.write.mock.calls).toEqual([[7, "pi --resume\r"]]);
  });

  it("waits for a leaf that appears late", async () => {
    let leafId: number | null = null;
    const d = deps(() => leafId);

    const launch = launchInSession("pi", d);
    await vi.advanceTimersByTimeAsync(500);
    expect(d.whenReady).not.toHaveBeenCalled();

    leafId = 7;
    await vi.advanceTimersByTimeAsync(50);
    expect(await launch).toBe(7);
    expect(d.write.mock.calls).toEqual([[7, "pi\r"]]);
  });

  it("gives up when the leaf never appears", async () => {
    const d = deps(() => null);

    const launch = launchInSession("pi", d);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(await launch).toBeNull();
    expect(d.whenReady).not.toHaveBeenCalled();
    expect(d.write).not.toHaveBeenCalled();
  });

  it("returns null when the terminal rejects the write", async () => {
    const d = deps(() => 7, false);

    expect(await launchInSession("pi", d)).toBeNull();
    expect(d.write).toHaveBeenCalledOnce();
  });
});
