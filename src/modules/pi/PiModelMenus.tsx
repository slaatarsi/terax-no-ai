import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  ArrowDown01Icon,
  Settings01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { toast } from "sonner";
import type { PiConversation } from "./lib/conversation";
import {
  groupModels,
  modelKey,
  modelName,
  type PiModelOption,
  requestModelOptions,
  selectableModels,
  selectModel,
} from "./lib/modelOptions";
import type { PiModel } from "./lib/protocol";
import { errorText, type PiRequest } from "./lib/view";
import { PiModelScopeDialog } from "./PiModelScopeDialog";

const ITEM = "text-[12px]";
// `muted`, the usual hover color, equals `popover` in the default dark theme.
const ACTION = "w-full justify-between hover:bg-accent dark:hover:bg-accent";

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
  const [modelOpen, setModelOpen] = useState(false);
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

  return (
    <div className="ml-auto flex min-w-0 items-center gap-1">
      <Popover
        open={modelOpen}
        onOpenChange={(open) => {
          setModelOpen(open);
          refresh(open);
        }}
      >
        <PopoverTrigger asChild>
          <MenuButton
            label="Model"
            value={name}
            disabled={!ready || !modelOptions}
          />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          collisionPadding={8}
          aria-label="Model"
          className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1rem)] gap-0 overflow-hidden p-0"
        >
          <PiModelPicker
            models={modelOptions ? selectableModels(modelOptions) : []}
            current={model}
            defaultModel={modelOptions?.defaultModel ?? null}
            onSelect={(next) => {
              setModelOpen(false);
              if (modelKey(next) === key) return;
              change(
                selectModel(
                  onRequest,
                  next,
                  modelOptions?.defaultLevel ?? null,
                ),
              );
            }}
            onUseByDefault={() =>
              change(
                requestModelOptions(onRequest, {
                  defaultModel: { provider, id },
                }),
              )
            }
            onChooseScope={() => {
              setModelOpen(false);
              setScopeOpen(true);
            }}
          />
        </PopoverContent>
      </Popover>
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

type PickerProps = {
  models: PiModelOption[];
  current: PiModel;
  /** As `modelKey`. */
  defaultModel: string | null;
  onSelect: (model: PiModelOption) => void;
  onUseByDefault: () => void;
  onChooseScope: () => void;
};

export function PiModelPicker({
  models,
  current,
  defaultModel,
  onSelect,
  onUseByDefault,
  onChooseScope,
}: PickerProps) {
  const [query, setQuery] = useState("");
  const groups = groupModels(models, query);
  const currentKey = modelKey(current);
  const isDefault = currentKey === defaultModel;
  return (
    <>
      <Command
        shouldFilter={false}
        defaultValue={currentKey}
        label="Search models"
        className="h-auto min-h-0 rounded-none pb-0"
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search models"
        />
        {groups.length === 0 && (
          <p
            role="status"
            className="px-4 py-4 text-center text-xs text-muted-foreground"
          >
            No models found.
          </p>
        )}
        {/* Small windows: Radix shrinks the popover only after cmdk has scrolled
            to the current model, so the list needs its own limit. */}
        <CommandList
          label="Models"
          className="max-h-[min(18rem,calc(100vh-10rem))] min-h-0"
        >
          {groups.map(({ provider, models }) => (
            <CommandGroup key={provider} heading={provider}>
              {models.map((option) => {
                const key = modelKey(option);
                return (
                  <CommandItem
                    key={key}
                    value={key}
                    title={key}
                    // cmdk uses `aria-selected` for the highlighted item.
                    aria-checked={key === currentKey}
                    data-checked={key === currentKey}
                    className="py-1.5 text-xs data-selected:bg-accent"
                    onSelect={() => onSelect(option)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {modelName(option)}
                    </span>
                    {key === defaultModel && <DefaultMark />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
      {/* Outside the list: a search must not hide them or put Enter on them. */}
      <div className="flex shrink-0 flex-col border-t border-border/50 p-1.5">
        <Button
          size="xs"
          variant="ghost"
          className={`${ACTION} aria-disabled:opacity-50`}
          // Pi always has a default; choosing another one replaces it.
          // Not `disabled`, which would drop the focus after a press.
          aria-disabled={isDefault}
          aria-pressed={isDefault}
          onClick={() => {
            if (!isDefault) onUseByDefault();
          }}
        >
          <span className="truncate">Use {modelName(current)} by default</span>
          {isDefault && <HugeiconsIcon icon={Tick02Icon} size={14} />}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          className={ACTION}
          onClick={onChooseScope}
        >
          Choose scoped models…
          <HugeiconsIcon icon={Settings01Icon} size={14} />
        </Button>
      </div>
    </>
  );
}

function DefaultMark() {
  return (
    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
      Default
    </span>
  );
}

/** The props that a trigger passes on belong to the button. */
function MenuButton({
  label,
  value,
  ...props
}: { label: string; value: string } & ComponentProps<typeof Button>) {
  return (
    <Button
      size="xs"
      variant="ghost"
      aria-label={`${label}: ${value}`}
      title={label}
      className="min-w-0 gap-1 rounded-md px-1.5 text-[length:inherit]"
      {...props}
    >
      <span className="truncate">{value}</span>
      <HugeiconsIcon icon={ArrowDown01Icon} size={12} className="shrink-0" />
    </Button>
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
        <MenuButton label={label} value={value} disabled={disabled} />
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
