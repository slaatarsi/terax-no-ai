import { PiLogoIcon } from "@/components/piLogoIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PiCommandInfo } from "./lib/protocol";
import { type PiStartup, startupSections } from "./lib/startup";

type Props = {
  startup: PiStartup;
  commands: PiCommandInfo[];
  notices: string[];
};

/** What Pi loaded, like the first screen of Pi in a terminal. */
export function PiStartupRecap({ startup, commands, notices }: Props) {
  return (
    <section
      aria-label="Pi startup"
      className="flex flex-col gap-3 px-4 pt-3 text-xs text-muted-foreground select-text"
    >
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <HugeiconsIcon icon={PiLogoIcon} size={16} className="shrink-0" />
        Pi v{startup.version}
      </p>
      <dl className="flex flex-col gap-3">
        {startupSections(startup, commands).map(({ label, items }) => (
          <div key={label}>
            <dt className="font-medium text-foreground">{label}</dt>
            <dd className="mt-0.5 leading-5 [overflow-wrap:anywhere]">
              {items.join(", ")}
            </dd>
          </div>
        ))}
      </dl>
      {notices.map((notice) => (
        <p
          key={notice}
          className="whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {notice}
        </p>
      ))}
    </section>
  );
}
