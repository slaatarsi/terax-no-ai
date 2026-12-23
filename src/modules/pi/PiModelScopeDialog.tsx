import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  modelKey,
  modelName,
  type PiModelOptions,
  type PiModelsChange,
} from "./lib/modelOptions";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: PiModelOptions;
  onChange: (scope: NonNullable<PiModelsChange["scope"]>) => void;
};

/** Moves models in and out of Pi's scope; it stays open for several. */
export function PiModelScopeDialog({
  open,
  onOpenChange,
  options: { models, defaultModel },
  onChange,
}: Props) {
  const scoped = models.filter((model) => model.scoped);
  const groups = [
    { heading: "Scoped", items: scoped },
    { heading: "Not scoped", items: models.filter((m) => !m.scoped) },
  ];
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Scoped models"
      description="Choose the models that Pi offers in its model menu"
    >
      <Command>
        <CommandInput placeholder="Search models" />
        <p className="px-4 pt-2 text-xs text-muted-foreground">
          {scoped.length > 0
            ? "Pi offers the scoped models. The default model stays scoped."
            : "Nothing is scoped, so Pi offers every model."}
        </p>
        <CommandList className="max-h-96">
          <CommandEmpty>No models found.</CommandEmpty>
          {groups
            .filter(({ items }) => items.length > 0)
            .map(({ heading, items }) => (
              <CommandGroup key={heading} heading={heading}>
                {items.map((model) => {
                  const { provider, id } = model;
                  const key = modelKey(model);
                  const isDefault = key === defaultModel;
                  return (
                    <CommandItem
                      key={key}
                      value={key}
                      keywords={[modelName(model)]}
                      title={key}
                      data-checked={model.scoped}
                      // The last one may go: that ends the scope.
                      disabled={isDefault && model.scoped && scoped.length > 1}
                      onSelect={() =>
                        onChange({ provider, id, scoped: !model.scoped })
                      }
                    >
                      <span className="truncate">{modelName(model)}</span>
                      <span className="shrink-0 text-xs font-normal text-muted-foreground">
                        {provider}
                        {isDefault && " · Default"}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
