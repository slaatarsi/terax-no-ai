import { PiLogoIcon } from "@/components/piLogoIcon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { loadPiProfiles } from "./lib/piProfiles";

type Props = {
  onLaunch: (command: string) => void;
  onOpenTab: (profile: string | null) => void;
  onResumeTab: () => void;
  tabDisabled: boolean;
};

export function PiMenu({
  onLaunch,
  onOpenTab,
  onResumeTab,
  tabDisabled,
}: Props) {
  const [profiles, setProfiles] = useState<string[]>([]);

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) void loadPiProfiles().then(setProfiles);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          title="Open Pi"
          className="shrink-0 gap-1.5 rounded-md px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <HugeiconsIcon icon={PiLogoIcon} size={14} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-44"
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => onLaunch("pi")}>
            Open Pi
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onLaunch("pi --resume")}>
            Resume session
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger
              disabled={tabDisabled}
              className="data-disabled:pointer-events-none data-disabled:opacity-50"
            >
              Open as Pi tab
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuItem onSelect={() => onOpenTab(null)}>
                  Pi
                </DropdownMenuItem>
                {profiles.map((profile) => (
                  <DropdownMenuItem
                    key={profile}
                    onSelect={() => onOpenTab(profile)}
                  >
                    {profile}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          <DropdownMenuItem disabled={tabDisabled} onSelect={onResumeTab}>
            Resume in Pi tab...
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {profiles.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Profiles</DropdownMenuLabel>
              {profiles.map((profile) => (
                <DropdownMenuItem
                  key={profile}
                  onSelect={() => onLaunch(profile)}
                >
                  {profile}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
