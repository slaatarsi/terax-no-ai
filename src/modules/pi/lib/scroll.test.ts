import { expect, it } from "vitest";
import type { PiAssistantItem, PiItem } from "./conversation";
import { followOutput, hasNewActivity, isAtEnd, promptTarget } from "./scroll";
import { followsOutput } from "./view";

const at = (scrollTop: number, scrollHeight = 1000) => ({
  scrollTop,
  scrollHeight,
  clientHeight: 200,
});

it("keeps the end in view while the newest element fits", () => {
  expect(followOutput(at(750), 900)).toEqual({ top: 800, following: true });
  expect(followOutput(at(0, 200), 12)).toEqual({ top: 0, following: true });
});

it("holds the first line of an element that outgrows the view", () => {
  // The first line is at 716, below the 16 px margin.
  expect(followOutput(at(690), 716)).toEqual({ top: 700, following: false });
  // It outgrew the view in one step.
  expect(followOutput(at(100, 5000), 716)).toEqual({
    top: 700,
    following: false,
  });
});

it("compares with a tolerance of 1 px", () => {
  expect(followOutput(at(700.6), 716).following).toBe(false);
  expect(followOutput(at(701.5), 716).following).toBe(true);
  expect(followOutput(at(700), 815.5).following).toBe(true);
  expect(followOutput(at(700), 814.5).following).toBe(false);
  expect(isAtEnd(at(799.2))).toBe(true);
  expect(isAtEnd(at(798.5))).toBe(false);
});

it("follows the end again after a jump past the first line", () => {
  expect(followOutput(at(800, 1100), 716)).toEqual({
    top: 900,
    following: true,
  });
  expect(followOutput(at(900, 1300), 716)).toEqual({
    top: 1100,
    following: true,
  });
});

it("does not follow again when a held view's output grows", () => {
  const { top, following } = followOutput(at(690), 716);
  expect(followsOutput(following, top, at(top, 1200))).toBe(false);
  expect(followsOutput(following, top, at(top, 5000))).toBe(false);
});

it("steps through every prompt and stops at both ends", () => {
  const tops = [0, 300.4, 500];
  expect(promptTarget(tops, "previous", at(0))).toBeNull();
  expect(promptTarget(tops, "next", at(0))).toBe(300.4);
  expect(promptTarget(tops, "next", at(300))).toBe(500);
  expect(promptTarget(tops, "next", at(500))).toBeNull();
  expect(promptTarget(tops, "previous", at(500))).toBe(300.4);
  expect(promptTarget(tops, "previous", at(301))).toBe(0);
  expect(promptTarget([], "previous", at(500))).toBeNull();
});

it("goes from the middle of a block to its own prompt first", () => {
  expect(promptTarget([0, 300, 500], "previous", at(420))).toBe(300);
  expect(promptTarget([0, 300, 500], "next", at(420))).toBe(500);
});

it("has no next prompt at the end, where the last ones are in view", () => {
  expect(promptTarget([0, 850, 950], "next", at(500))).toBe(850);
  expect(promptTarget([0, 850, 950], "next", at(800))).toBeNull();
});

const prompt: PiItem = { kind: "user", id: 1, text: "Go" };
const reply = (text: string, streaming = true): PiAssistantItem => ({
  kind: "assistant",
  id: 2,
  blocks: text ? [{ type: "text", text }] : [],
  streaming,
  stopReason: null,
  error: null,
});

it("reports items that were added or have grown", () => {
  const seen = [prompt, reply("One")];
  expect(hasNewActivity(seen, [prompt, reply("One two")])).toBe(true);
  expect(hasNewActivity(seen, [...seen, { ...prompt, id: 3 }])).toBe(true);
  const call = { type: "toolCall", id: "t", name: "bash", args: null } as const;
  const withCall = { ...reply("One"), blocks: [...reply("One").blocks, call] };
  expect(hasNewActivity(seen, [prompt, withCall])).toBe(true);
  expect(
    hasNewActivity(seen, [prompt, { ...reply("One"), error: "Overloaded" }]),
  ).toBe(true);
});

it("reports nothing while no item shows more than before", () => {
  const seen = [prompt, reply("One")];
  expect(hasNewActivity(seen, seen)).toBe(false);
  expect(hasNewActivity(seen, [...seen])).toBe(false);
  // The reply ended, or started without any content yet.
  expect(hasNewActivity(seen, [prompt, reply("One", false)])).toBe(false);
  expect(hasNewActivity([prompt], [prompt, reply("")])).toBe(false);
  expect(hasNewActivity(seen, [])).toBe(false);
});
