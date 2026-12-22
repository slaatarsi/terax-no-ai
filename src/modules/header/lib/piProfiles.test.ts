import { describe, expect, it } from "vitest";
import { piProfileCommands } from "./piProfiles";

describe("piProfileCommands", () => {
  it("lists profile scripts and skips other files", () => {
    expect(
      piProfileCommands([
        "pi-coder.ps1",
        "pi-coder-pro.ps1",
        "pi-storeep.md",
        "notes.ps1",
      ]),
    ).toEqual(["pi-coder", "pi-coder-pro"]);
  });

  it("rejects names a shell would interpret", () => {
    expect(
      piProfileCommands(["pi-a;calc.ps1", "pi-$(x).ps1", "pi-a b.ps1"]),
    ).toEqual([]);
  });
});
