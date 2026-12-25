import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Props = {
  src: string | undefined;
  alt: string;
  className: string;
  imageClassName: string;
};

/** A small view of an image, which opens it as large as the window allows. */
export function PiImageButton({ src, alt, className, imageClassName }: Props) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`Enlarge ${alt}`}
          title={`Enlarge ${alt}`}
          className={cn(
            "block cursor-zoom-in rounded border outline-none hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/50",
            className,
          )}
        >
          <img
            src={src}
            alt={alt}
            decoding="async"
            className={cn("block rounded-[inherit]", imageClassName)}
          />
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="w-max max-w-[calc(100vw-2rem)] gap-3 rounded-xl p-3 sm:max-w-[calc(100vw-2rem)]"
      >
        <DialogTitle className="truncate pr-10 text-sm leading-8" title={alt}>
          {alt}
        </DialogTitle>
        <img
          src={src}
          alt={alt}
          className="mx-auto max-h-[calc(100vh-7rem)] max-w-[calc(100vw-3.5rem)] rounded"
        />
      </DialogContent>
    </Dialog>
  );
}
