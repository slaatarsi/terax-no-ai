import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutEffect, useState } from "react";
import { PiImageButton } from "./PiImageButton";

export type PiImage = { path: string; file: File };

type Props = {
  images: PiImage[];
  saving: boolean;
  onRemove: (path: string) => void;
};

/** The images whose paths are in the draft. */
export function PiAttachments({ images, saving, onRemove }: Props) {
  if (images.length === 0 && !saving) return null;
  return (
    <ul
      aria-label="Attached images"
      className="flex max-h-32 flex-wrap items-center gap-2 overflow-y-auto px-3 pt-2.5"
    >
      {images.map(({ path, file }) => (
        <li key={path} className="relative size-14 shrink-0">
          <Thumbnail file={file} />
          <Button
            size="icon-xs"
            variant="secondary"
            aria-label={`Remove ${file.name}`}
            title={`Remove ${file.name}`}
            className="absolute top-0.5 right-0.5 size-5"
            onClick={() => onRemove(path)}
          >
            <HugeiconsIcon icon={Cancel01Icon} />
          </Button>
        </li>
      ))}
      {saving && (
        <li className="flex size-14 shrink-0 items-center justify-center rounded-md border border-pi-border text-pi-muted">
          <Spinner aria-label="Adding images" />
        </li>
      )}
    </ul>
  );
}

/** Its object URL exists only while it is on the page. */
function Thumbnail({ file }: { file: File }) {
  const [src, setSrc] = useState<string>();
  useLayoutEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <PiImageButton
      src={src}
      alt={file.name}
      className="size-full rounded-md border-pi-border"
      imageClassName="size-full object-cover text-xs"
    />
  );
}
