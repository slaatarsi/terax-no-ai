import { PiLogoIcon } from "@/components/piLogoIcon";
import { cn } from "@/lib/utils";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PiCommandInfo } from "./lib/protocol";
import { type PiStartup, startupSections } from "./lib/startup";
import { CONVERSATION_COLUMN } from "./PiMessage";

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
      className={cn(
        CONVERSATION_COLUMN,
        "flex flex-col gap-3 px-4 pt-3 text-sm text-foreground/85 select-text",
      )}
    >
      <p className="flex items-center gap-2 font-semibold text-foreground">
        <HugeiconsIcon icon={PiLogoIcon} size={16} className="shrink-0" />
        Pi v{startup.version}
      </p>
      <dl className="flex flex-col gap-3">
        {startupSections(startup, commands).map(({ label, items }) => (
          <div key={label}>
            <dt className="font-semibold text-foreground">{label}</dt>
            <dd className="mt-0.5 leading-relaxed [overflow-wrap:anywhere]">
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
