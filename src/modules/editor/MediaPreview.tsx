import { cn } from "@/lib/utils";
import { useCallback, useState } from "react";
import { bindMediaPlayback } from "./lib/mediaPreview";

type Props = {
  kind: "video" | "audio";
  src: string;
  active: boolean;
};

export function MediaPreview({ kind, src, active }: Props) {
  const bindMedia = useCallback(
    (media: HTMLMediaElement | null) => {
      if (media) return bindMediaPlayback(media, active);
    },
    [active],
  );
  const Media = kind;
  return (
    <Media
      ref={bindMedia}
      controls
      preload="metadata"
      className={cn(
        kind === "video" ? "max-w-full max-h-full" : "w-full max-w-md",
        !active && "hidden",
      )}
      src={src}
    />
  );
}

export function ImagePreview({ src, name }: { src: string; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (failedSrc === src) {
    return (
      <p className="px-6 text-center text-xs text-muted-foreground">
        {name} cannot be shown. The file is damaged, or this system does not
        support its format.
      </p>
    );
  }
  return (
    <img
      src={src}
      loading="lazy"
      decoding="async"
      className="max-w-full max-h-full object-contain rounded-md border border-border shadow-sm"
      style={{
        backgroundImage:
          "conic-gradient(var(--muted) 0.25turn, transparent 0.25turn 0.5turn, var(--muted) 0.5turn 0.75turn, transparent 0.75turn)",
        backgroundSize: "20px 20px",
      }}
      alt={name}
      onError={() => setFailedSrc(src)}
    />
  );
}
