import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import {
  hasImagePath,
  insertAtSelection,
  pastedImages,
  removeImagePath,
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

const path = "C:\\Temp dir\\pi-clipboard-aB3.png";

it("finds a path next to punctuation", () => {
  for (const draft of [path, `(${path})`, `see "${path}".`, `${path}, then`]) {
    expect(hasImagePath(draft, path)).toBe(true);
  }
});

it("does not take an edited path for the image", () => {
  for (const draft of [
    "",
    path.slice(0, -1),
    path.replace("aB3", "aB"),
    `${path}x`,
    `${path}.bak`,
    `${path}\\x`,
    `x${path}`,
  ]) {
    expect(hasImagePath(draft, path)).toBe(false);
    expect(removeImagePath(draft, path)).toBe(draft);
  }
  expect(hasImagePath(`${path}x ${path}`, path)).toBe(true);
});

it("removes a path and leaves the other text alone", () => {
  const { draft } = insertAtSelection("see this", 3, 3, path);
  expect(removeImagePath(draft, path)).toBe("see this");
  expect(removeImagePath(`${path} `, path)).toBe("");
  expect(removeImagePath(`(${path}) a  b\n`, path)).toBe("() a  b\n");
  expect(removeImagePath(`a:${path} b`, path)).toBe("a: b");
});

it("removes a repeated path everywhere", () => {
  expect(removeImagePath(`${path} ${path} a ${path}\nb`, path)).toBe("a \nb");
  expect(removeImagePath(`${path}x ${path} b`, path)).toBe(`${path}x b`);
});
