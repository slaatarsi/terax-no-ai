import { invoke } from "@tauri-apps/api/core";

/** Empty when text was copied too, e.g. cells of a spreadsheet. */
export function pastedImages(data: DataTransfer): File[] {
  if (data.getData("text/plain")) return [];
  return [...data.files].filter((file) => file.type.startsWith("image/"));
}

/** Pi reads images by path, so each one becomes a temporary file. */
export function savePastedImages(images: File[]): Promise<string[]> {
  return Promise.all(
    images.map(async (image) =>
      invoke<string>(
        "pi_save_pasted_image",
        new Uint8Array(await image.arrayBuffer()),
      ),
    ),
  );
}

/** Replaces the selection, with spaces around the text where they are missing. */
export function insertAtSelection(
  draft: string,
  from: number,
  to: number,
  text: string,
): { draft: string; cursor: number } {
  const before = draft.slice(0, from);
  const after = draft.slice(to);
  const inserted = `${/\S$/.test(before) ? " " : ""}${text}${/^\s/.test(after) ? "" : " "}`;
  return {
    draft: before + inserted + after,
    cursor: before.length + inserted.length,
  };
}

/** Next place of the whole path; one that was edited into another path is not it. */
function pathIndex(draft: string, path: string, from: number): number {
  let at = draft.indexOf(path, from);
  while (at !== -1) {
    const end = at + path.length;
    if (
      !/[\w/\\~.]/.test(draft.charAt(at - 1)) &&
      !/^(?:[\w/\\~]|[.-]\w)/.test(draft.slice(end, end + 2))
    ) {
      return at;
    }
    at = draft.indexOf(path, at + 1);
  }
  return -1;
}

export function hasImagePath(draft: string, path: string): boolean {
  return pathIndex(draft, path, 0) !== -1;
}

/** Every occurrence goes, each with the space that would be left double. */
export function removeImagePath(draft: string, path: string): string {
  let kept = "";
  let from = 0;
  let at = pathIndex(draft, path, 0);
  while (at !== -1) {
    kept += draft.slice(from, at);
    from = at + path.length;
    if (draft[from] === " " && !/\S$/.test(kept)) from++;
    at = pathIndex(draft, path, from);
  }
  return kept + draft.slice(from);
}
