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
