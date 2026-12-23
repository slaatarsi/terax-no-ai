import { expect, it } from "vitest";
import { coercePiFontSize } from "@/modules/settings/store";
import { piTextStyle } from "./textStyle";

it("keeps emphasized text heavier than the chosen weight", () => {
  expect(piTextStyle(16, "normal")).toEqual({
    "--text-sm": "16px",
    "--text-xs": "15px",
    "--font-weight-medium": 500,
    "--font-weight-semibold": 600,
    fontWeight: 400,
  });
  expect(piTextStyle(16, "bold")).toMatchObject({
    "--font-weight-medium": 800,
    fontWeight: 700,
  });
});

it("accepts only the offered sizes", () => {
  expect(coercePiFontSize(18)).toBe(18);
  for (const value of [undefined, 0, 99, "18"]) {
    expect(coercePiFontSize(value)).toBe(15);
  }
});
