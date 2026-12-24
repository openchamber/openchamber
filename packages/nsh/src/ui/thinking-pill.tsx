import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";

export type ThinkingPillProps = {
  value: string;
  options: string[];
  disabled?: boolean;
  onChange: (value: string) => void;
  isMobile?: boolean;
  defaultOpen?: boolean;
  testID?: string;
};

const DEFAULT_KEY = "rightSidebar.contextNotesTodo.sendDialog.variant.default";
const CAPITALIZE = { textTransform: "capitalize" } as const;

function ThinkingPillTrigger(props: Pick<ThinkingPillProps, "value" | "disabled" | "isMobile" | "testID">) {
  const label = () => props.value || t(DEFAULT_KEY);
  return (
    <View
      testID={props.testID}
      role={props.disabled ? undefined : "button"}
      accessibilityLabel={props.disabled ? undefined : label()}
      class={`${dropdownTriggerVariants({ size: props.isMobile ? "mobile" : "default" })} self-start w-fit antialiased ${props.disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <DropdownTriggerEdges />
      <Text class="shrink-0 whitespace-nowrap text-[12px] leading-[17px] font-medium" style={CAPITALIZE}>
        {label()}
      </Text>
      <Icon name="arrow-down-s" class="size-4 text-muted-foreground" />
    </View>
  );
}

function ThinkingOption(props: { label: string; selected: boolean; capitalize?: boolean; onSelect: () => void; testID?: string }) {
  return (
    <DropdownMenuItem testID={props.testID} accessibilityLabel={props.label} onSelect={props.onSelect} class="text-[12.5px] leading-[18px]">
      <Text
        class={`min-w-0 shrink text-[12.5px] leading-[18px] font-medium ${props.selected ? "text-primary" : ""}`}
        style={props.capitalize ? CAPITALIZE : undefined}
      >
        {props.label}
      </Text>
    </DropdownMenuItem>
  );
}

export function ThinkingPill(props: ThinkingPillProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const trigger = () => (
    <ThinkingPillTrigger testID={props.testID} value={props.value} disabled={props.disabled} isMobile={props.isMobile} />
  );
  return () => props.disabled ? trigger() : (
    <DropdownMenu portalToBody defaultOpen={props.defaultOpen} trigger={trigger()} align="start" contentClass="max-w-[220px]">
      <ThinkingOption
        testID={id("default")}
        label={t(DEFAULT_KEY)}
        selected={!props.value}
        onSelect={() => props.onChange("")}
      />
      {props.options.map((option, index) => (
        <ThinkingOption
          testID={id(`option-${index}`)}
          label={option}
          selected={props.value === option}
          capitalize
          onSelect={() => props.onChange(option)}
        />
      ))}
    </DropdownMenu>
  );
}
