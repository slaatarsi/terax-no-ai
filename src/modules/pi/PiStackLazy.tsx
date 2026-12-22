import type { PiStack as PiStackType } from "@/modules/pi/PiStack";
import type { ComponentProps } from "react";
import { lazy, Suspense } from "react";

const PiStackInner = lazy(() =>
  import("@/modules/pi/PiStack").then((m) => ({ default: m.PiStack })),
);

type Props = ComponentProps<typeof PiStackType>;

export function PiStack(props: Props) {
  if (!props.tabs.some((tab) => tab.kind === "pi")) return null;
  return (
    <Suspense fallback={null}>
      <PiStackInner {...props} />
    </Suspense>
  );
}
