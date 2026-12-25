import { expect, it } from "vitest";
import {
  initialConversation,
  type PiConversation,
  reduceConversation,
} from "./conversation";
import { canReload } from "./tabStatus";

const at = (status: PiConversation["status"]): PiConversation => ({
  ...initialConversation,
  status,
});

it("reloads Pi unless that cuts off its start or its work", () => {
  expect(canReload(at("idle"), null)).toBe(true);
  expect(canReload(at("exited"), null)).toBe(true);
  expect(canReload(at("starting"), "Pi is not installed")).toBe(true);
  expect(canReload(at("starting"), null)).toBe(false);
  expect(canReload(at("running"), null)).toBe(false);
});

it("does not reload an idle Pi with work in the background", () => {
  const conversation = reduceConversation(at("idle"), {
    type: "compaction_start",
  });
  expect(canReload(conversation, null)).toBe(false);
});
