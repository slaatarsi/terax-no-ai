import type { IconSvgElement } from "@hugeicons/react";

/** Official Pi agent mark (pi.dev/favicon.svg) on the 24px icon grid. */
export const PiLogoIcon: IconSvgElement = [
  [
    "path",
    {
      key: "mark",
      d: "M3 3H16.5V12H21V21H16.5V12H12V16.5H7.5V21H3ZM7.5 7.5V12H12V7.5Z",
      fill: "currentColor",
      fillRule: "evenodd",
      // HugeiconsIcon strokes every path, which would thicken the mark.
      className: "stroke-none",
    },
  ],
];
