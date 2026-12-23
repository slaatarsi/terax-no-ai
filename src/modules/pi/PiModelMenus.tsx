import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ArrowDown01Icon, Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import type { PiConversation } from "./lib/conversation";
import {
  modelKey,
  modelName,
  requestModelOptions,
  selectableModels,
  selectModel,
} from "./lib/modelOptions";
import { errorText, type PiRequest } from "./lib/view";
import { PiModelScopeDialog } from "./PiModelScopeDialog";

const ITEM = "text-[12px]";

type Props = {
  conversation: PiConversation;
  onRequest: PiRequest;
};

/** The model and effort of this session, and their defaults for new ones. */
export function PiModelMenus({ conversation, onRequest }: Props) {
  const { model, modelOptions, thinkingLevel, status } = conversation;
  const key = model && modelKey(model);
  const ready = status === "idle" || status === "running";
  const [levels, setLevels] = useState<string[]>([]);
  const [scopeOpen, setScopeOpen] = useState(false);

  // The levels depend on the model.
  useEffect(() => {
    if (!key || !ready) return;
    let live = true;
    onRequest({ type: "get_available_thinking_levels" })
      .then((data) => live && setLevels(data.levels))
      .catch(() => live && setLevels([]));
    return () => {
      live = false;
    };
  }, [key, ready, onRequest]);

  if (!model) return null;
  const name = modelName(model);
  const change = (action: Promise<unknown>) => {
    action.catch((e) =>
      toast.error("Pi did not apply the change", { description: errorText(e) }),
    );
  };
  // Another Pi can have changed the defaults since.
  const refresh = (open: boolean) => {
    if (open) change(requestModelOptions(onRequest));
  };
  const { provider, id } = model;
  const ownLevel =
    modelOptions?.models.find((option) => modelKey(option) === key)
      ?.defaultLevel ?? null;
  const defaultLevel = ownLevel ?? modelOptions?.defaultLevel ?? null;
  const isDefaultModel = modelOptions?.defaultModel === key;

  return (
    <div className="ml-auto flex min-w-0 items-center gap-1">
      <Menu
        label="Model"
        value={name}
        disabled={!ready || !modelOptions}
        onOpenChange={refresh}
      >
        <DropdownMenuRadioGroup
          value={key ?? ""}
          onValueChange={(value) => {
            const next = modelOptions?.models.find(
              (option) => modelKey(option) === value,
            );
            if (!next || value === key) return;
            change(
              selectModel(onRequest, next, modelOptions?.defaultLevel ?? null),
            );
          }}
        >
          {(modelOptions ? selectableModels(modelOptions) : []).map(
            (option) => (
              <DropdownMenuRadioItem
                key={modelKey(option)}
                value={modelKey(option)}
                title={modelKey(option)}
                className={ITEM}
              >
                <span className="truncate">{modelName(option)}</span>
                {modelKey(option) === modelOptions?.defaultModel && (
                  <DefaultMark />
                )}
              </DropdownMenuRadioItem>
            ),
          )}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          className={ITEM}
          checked={isDefaultModel}
          // Pi always has a default; choosing another one replaces it.
          disabled={isDefaultModel}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={() =>
            change(
              requestModelOptions(onRequest, {
                defaultModel: { provider, id },
              }),
            )
          }
        >
          Use {name} by default
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem className={ITEM} onSelect={() => setScopeOpen(true)}>
          Choose scoped models…
          <HugeiconsIcon icon={Settings01Icon} size={14} className="ml-auto" />
        </DropdownMenuItem>
      </Menu>
      {modelOptions && (
        <PiModelScopeDialog
          open={scopeOpen}
          onOpenChange={setScopeOpen}
          options={modelOptions}
          onChange={(scope) =>
            change(requestModelOptions(onRequest, { scope }))
          }
        />
      )}
      {/* A model without effort levels has only one, `off`. */}
      {thinkingLevel && levels.length !== 1 && (
        <Menu
          label="Effort"
          value={thinkingLevel}
          disabled={!ready || !modelOptions || levels.length === 0}
          onOpenChange={refresh}
        >
          <DropdownMenuRadioGroup
            value={thinkingLevel}
            onValueChange={(level) =>
              change(onRequest({ type: "set_thinking_level", level }))
            }
          >
            {levels.map((level) => (
              <DropdownMenuRadioItem key={level} value={level} className={ITEM}>
                {level}
                {level === defaultLevel && <DefaultMark />}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            className={ITEM}
            checked={ownLevel === thinkingLevel}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              change(
                requestModelOptions(onRequest, {
                  effort: {
                    provider,
                    id,
                    level: checked ? thinkingLevel : null,
                  },
                }),
              )
            }
          >
            Use {thinkingLevel} by default for {name}
          </DropdownMenuCheckboxItem>
        </Menu>
      )}
    </div>
  );
}

function DefaultMark() {
  return (
    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
      Default
    </span>
  );
}

function Menu({
  label,
  value,
  disabled,
  onOpenChange,
  children,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          size="xs"
          variant="ghost"
          disabled={disabled}
          aria-label={`${label}: ${value}`}
          title={label}
          className="min-w-0 gap-1 rounded-md px-1.5 text-[length:inherit]"
        >
          <span className="truncate">{value}</span>
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={12}
            className="shrink-0"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="w-72">
        <DropdownMenuLabel className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/85">
          {label}
        </DropdownMenuLabel>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
