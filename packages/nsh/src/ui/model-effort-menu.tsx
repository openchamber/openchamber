import { signal, Text, View } from "nsh";

import { listModelVariantIds } from "@/lib/modelVariants";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";

export type ModelEffortMenuProps = {
  providerID: string;
  modelID: string;
  variant: string | undefined;
  onChange: (variant: string | undefined) => void;
  appearance?: "inline" | "trigger";
  disabled?: boolean;
  tooltip?: string;
  defaultOpen?: boolean;
  testID?: string;
};

const INLINE = "flex-row h-4 items-center gap-0.5 rounded-[4px] px-0.5 text-[16px] leading-[24px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover disabled:opacity-50";

export function ModelEffortMenu(props: ModelEffortMenuProps) {
  const variants = select(useConfigStore, (state) => {
    const model = state.providers.find((provider) => provider.id === props.providerID)?.models.find((entry) => entry.id === props.modelID);
    return listModelVariantIds(model?.variants).join("\n");
  });
  return () => variants() ? <EffortMenu {...props} entries={variants()} /> : null;
}

function EffortMenu(props: ModelEffortMenuProps & { entries: string }) {
  const expanded = signal(props.defaultOpen === true && !props.disabled);
  const raised = () => props.appearance === "trigger";
  const defaultLabel = () => t("multirun.modelMultiSelect.variant.default");
  const label = () => props.variant ?? defaultLabel();
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const item = (value: string | undefined, index: number) => (
    <DropdownMenuItem
      testID={part(`option-${index}`)}
      accessibilityLabel={value ?? defaultLabel()}
      onSelect={() => props.onChange(value)}
    >
      {props.variant === value
        ? <Icon name="check" testID={part(`check-${index}`)} class="size-4 text-muted-foreground" />
        : <View class="size-4 shrink-0" />}
      <Text>{value ?? defaultLabel()}</Text>
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu
      align="start"
      open={expanded()}
      onOpenChange={(open) => {
        if (!open || !props.disabled) expanded.set(open);
      }}
      trigger={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={t("chat.parallel.models.effortAria", { effort: label() })}
          accessibilityState={{ disabled: props.disabled === true, expanded: expanded() }}
          disabled={props.disabled}
          class={`self-start w-fit max-w-full ${raised() ? `${dropdownTriggerVariants({ size: "default" })} focus-visible:bg-dropdown-trigger-bg-hover focus-visible:from-transparent` : INLINE}`}
          tooltip={props.tooltip && !expanded() ? rowTooltip(props.tooltip, { testID: part("tooltip") }) : undefined}
        >
          {raised() ? <DropdownTriggerEdges /> : null}
          <Icon name="brain-ai-3" class={`${raised() ? "size-3.5" : "size-3"} ${props.variant ? "text-status-info" : raised() ? "text-muted-foreground" : ""}`} />
          <Text class="min-w-0 max-w-24 shrink truncate">{label()}</Text>
          {raised() ? <Icon name="arrow-down-s" class="text-muted-foreground" /> : null}
        </View>
      }
    >
      {item(undefined, 0)}
      {props.entries.split("\n").map((entry, index) => item(entry, index + 1))}
    </DropdownMenu>
  );
}
