import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import {
  insertAtSelection,
  pastedImages,
  savePastedImages,
} from "./pasteImage";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const image = new File([new Uint8Array([1, 2])], "a.png", {
  type: "image/png",
});
const clipboard = (text: string, files: File[]) =>
  ({ getData: () => text, files }) as unknown as DataTransfer;

it("takes images unless text was copied with them", () => {
  const other = new File(["x"], "a.txt", { type: "text/plain" });
  expect(pastedImages(clipboard("", [image, other]))).toEqual([image]);
  expect(pastedImages(clipboard("cell", [image]))).toEqual([]);
});

it("saves the bytes of each image", async () => {
  vi.mocked(invoke).mockResolvedValue("C:/tmp/a.png");
  expect(await savePastedImages([image])).toEqual(["C:/tmp/a.png"]);
  expect(invoke).toHaveBeenCalledWith(
    "pi_save_pasted_image",
    new Uint8Array([1, 2]),
  );
});

it("separates an inserted path from the text around it", () => {
  expect(insertAtSelection("", 0, 0, "P")).toEqual({ draft: "P ", cursor: 2 });
  expect(insertAtSelection("see this", 3, 3, "P").draft).toBe("see P this");
  expect(insertAtSelection("a old b", 2, 5, "P").draft).toBe("a P b");
});
