import { platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { memo } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { Input } from "./input/input";
import { settingsAnchor } from "./settings-anchors";
import { TooltipContent } from "./tooltip";

export const SETTINGS_CARD_GRID_CLASS = "grid grid-cols-1 gap-3 @xl:grid-cols-2 @3xl:grid-cols-3";

const CARD_CLASS = "group min-h-[132px] flex-col rounded-xl p-4 focus-visible:ring-2 focus-visible:ring-interactive-focus-ring";

const finePointer = platform.idiom !== "phone" && platform.idiom !== "pad";
const wideTouch = platform.idiom === "pad";

export type SettingsCardTone = "success" | "warning" | "error" | "info" | "neutral";

const TONE_CLASS = {
  success: "bg-status-success/15 text-status-success",
  warning: "bg-status-warning/15 text-status-warning",
  error: "bg-status-error/15 text-status-error",
  info: "bg-status-info/15 text-status-info",
  neutral: "bg-tile-inset text-muted-foreground",
} satisfies Record<SettingsCardTone, string>;

const isPrimitive = (node: JSX.Element): node is string | number => Object(node) instanceof String || Object(node) instanceof Number;

const PILL_TEXT = "text-[10px] leading-[15px] font-medium";
const CHIP_TEXT = "text-[10px] font-medium";

export type SettingsCardPillProps = {
  tone: SettingsCardTone;
  children: JSX.Element;
  testID?: string;
};

export function SettingsCardPill(props: SettingsCardPillProps) {
  return () => (
    <View testID={props.testID} class={cx("max-w-40 shrink-0 flex-row rounded-full px-2 py-0.5", TONE_CLASS[props.tone])}>
      {isPrimitive(props.children) ? <Text class={cx("truncate", PILL_TEXT)}>{props.children}</Text> : props.children}
    </View>
  );
}

export type SettingsCardChipProps = {
  children: JSX.Element;
  class?: `leading-${string}`;
  testID?: string;
};

export function SettingsCardChip(props: SettingsCardChipProps) {
  return () => (
    <View testID={props.testID} class={cx("shrink-0 flex-row rounded-full bg-tile-inset px-2 py-px", props.class ?? "leading-[17px] max-[1025px]:pointer-coarse:leading-[23px]")}>
      {isPrimitive(props.children) ? <Text class={CHIP_TEXT}>{props.children}</Text> : props.children}
    </View>
  );
}

export interface SettingsCardAction {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  onSelect: () => void;
  testID?: string;
}

function ActionLabel(props: { action: SettingsCardAction }) {
  return (
    <>
      {props.action.icon ? <Icon name={props.action.icon} class="size-4" /> : null}
      <Text>{props.action.label}</Text>
    </>
  );
}

export type SettingsCardProps = {
  icon: JSX.Element;
  title: string;
  subtitle?: string;
  description?: string;
  badges?: JSX.Element;
  footer?: JSX.Element;
  muted?: boolean;
  onOpen?: () => void;
  actions?: readonly SettingsCardAction[];
  actionsLabel?: string;
  control?: JSX.Element;
  testID?: string;
};

const present = (node: JSX.Element | undefined): boolean => Boolean(node);

export function SettingsCard(props: SettingsCardProps) {
  const menuOpen = signal(false);
  return () => {
    const actions = props.actions ?? [];
    const hasActions = actions.length > 0;
    const hasControl = props.control !== null && props.control !== undefined;
    const wrapped = hasActions || hasControl;
    const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
    const footerPadding = hasControl ? "pe-24" : hasActions && !finePointer ? "pe-8" : "";
    const showOpenArrow = !hasActions || (!hasControl && finePointer);

    const body = (
      <>
        <View class="flex-row items-start justify-between gap-2">
          <View
            testID={part("icon")}
            class={cx("size-10 shrink-0 items-center justify-center rounded-[10px] bg-tile-inset", props.muted && "opacity-60")}
          >
            {props.icon}
          </View>
          {present(props.badges) ? (
            <View testID={part("badges")} class="min-w-0 shrink flex-row flex-wrap justify-end gap-1">{props.badges}</View>
          ) : null}
        </View>
        <View class={cx("mt-3 min-w-0", props.muted && "opacity-60")}>
          <Text
            class="truncate text-[14px] leading-[20px] font-semibold text-foreground"
            tooltip={<TooltipContent><Text>{props.title}</Text></TooltipContent>}
          >
            {props.title}
          </Text>
          {props.subtitle ? (
            <Text
              class="mt-0.5 truncate font-mono text-[12px] leading-[17px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
              tooltip={<TooltipContent><Text>{props.subtitle}</Text></TooltipContent>}
            >
              {props.subtitle}
            </Text>
          ) : null}
          {props.description ? (
            <Text class="mt-1 line-clamp-2 text-[12px] leading-[17px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.description}</Text>
          ) : null}
        </View>
        <View
          testID={part("footer")}
          class={cx("mt-auto min-w-0 flex-row items-center gap-2 pt-3 text-[12px] leading-[17px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", footerPadding)}
        >
          {isPrimitive(props.footer) ? <Text>{props.footer}</Text> : props.footer}
          {props.onOpen && showOpenArrow ? (
            <View
              accessibilityElementsHidden
              class="ms-auto size-4 shrink-0 opacity-0 transition-opacity duration-150 group-hover:opacity-70 group-focus-visible:opacity-70"
            >
              <Icon name="arrow-right-s" class="size-4" />
            </View>
          ) : null}
        </View>
      </>
    );

    const card = props.onOpen ? (
      <View
        testID={wrapped ? part("card") : props.testID}
        role="button"
        focusable
        accessibilityLabel={props.title}
        onPress={props.onOpen}
        class={cx(CARD_CLASS, "h-full w-full bg-oc-tile hover:bg-foreground/7 dark:hover:bg-foreground/[0.055]")}
      >
        {body}
      </View>
    ) : (
      <View testID={wrapped ? part("card") : props.testID} class={cx(CARD_CLASS, "h-full bg-oc-tile")}>{body}</View>
    );

    if (!wrapped) return card;

    if (!hasActions) {
      return (
        <View testID={props.testID} class="group relative">
          {card}
          <View class="absolute bottom-3 end-3 flex-row items-center gap-1">{props.control}</View>
        </View>
      );
    }

    const moreButton = !finePointer ? (
      <DropdownMenu
        open={menuOpen()}
        onOpenChange={(open) => menuOpen.set(open)}
        align="end"
        contentClass="w-fit min-w-32"
        trigger={(
          <Button
            testID={part("actions")}
            variant="ghost"
            size="icon"
            accessibilityLabel={props.actionsLabel}
            class={cx(
              "h-7 w-7 text-muted-foreground transition-opacity",
              wideTouch && !menuOpen() && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
            )}
          >
            <Icon name="more" class="size-4" />
          </Button>
        )}
      >
        {actions.map((action, index) => (
          <DropdownMenuItem
            testID={action.testID ?? part(`action-${index}`)}
            variant={action.destructive ? "destructive" : "default"}
            onSelect={action.onSelect}
          >
            <ActionLabel action={action} />
          </DropdownMenuItem>
        ))}
      </DropdownMenu>
    ) : null;

    return (
      <ContextMenu
        triggerTestID={props.testID}
        triggerClass="group relative"
        popupClass="w-fit min-w-32"
        trigger={(
          <>
            {card}
            <View class="absolute bottom-3 end-3 flex-row items-center gap-1">
              {moreButton}
              {props.control}
            </View>
          </>
        )}
      >
        {actions.map((action, index) => (
          <ContextMenuItem
            testID={action.testID ? `${action.testID}-context` : part(`context-action-${index}`)}
            class={action.destructive ? "text-destructive focus:text-destructive" : undefined}
            onSelect={action.onSelect}
          >
            <ActionLabel action={action} />
          </ContextMenuItem>
        ))}
      </ContextMenu>
    );
  };
}

export type SettingsAddCardProps = {
  label: string;
  hint?: string;
  onClick: () => void;
  settingsItem?: string;
  testID?: string;
};

export function SettingsAddCard(props: SettingsAddCardProps) {
  const anchor = settingsAnchor(() => props.settingsItem);
  return () => (
    <View
      ref={anchor.ref}
      testID={props.testID}
      role="button"
      focusable
      accessibilityLabel={props.label}
      onPress={props.onClick}
      class={cx(
        CARD_CLASS,
        "items-center justify-center gap-2 border border-dashed border-foreground/14 text-muted-foreground hover:bg-foreground/3 hover:text-foreground",
        anchor.highlightClass(),
      )}
    >
      <View class="size-10 items-center justify-center rounded-[10px] bg-tile-inset">
        <Icon name="add" class="size-5" />
      </View>
      <Text class="text-center text-[13.5px] leading-[20px] font-medium max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.label}</Text>
      {props.hint ? <Text class="text-center text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.hint}</Text> : null}
    </View>
  );
}

export type SettingsCardSearchProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  class?: string;
  compact?: boolean;
  testID?: string;
};

export function SettingsCardSearch(props: SettingsCardSearchProps) {
  return () => (
    <View testID={props.testID} class={cx("relative mb-4 max-w-[24rem]", props.class)}>
      <Input
        testID={props.testID ? `${props.testID}-input` : undefined}
        value={props.value}
        onChange={(next) => props.onChange(next)}
        placeholder={props.placeholder}
        label={props.placeholder}
        size={props.compact ? "compact" : "default"}
        class="ps-7 max-[1025px]:pointer-coarse:h-9"
        inputClass="max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:text-[16px]"
      />
      <View class="pointer-events-none absolute inset-y-0 start-2 justify-center" accessibilityElementsHidden>
        <Icon name="search" class="size-3.5 text-muted-foreground" />
      </View>
    </View>
  );
}

export type SettingsCardToolbarProps = {
  search: { value: string; onChange: (value: string) => void; placeholder: string; testID?: string } | null;
  actions: JSX.Element;
  testID?: string;
};

export function SettingsCardToolbar(props: SettingsCardToolbarProps) {
  const searchable = memo(() => Boolean(props.search));
  return (
    <View testID={props.testID} class="mb-4 flex-row flex-wrap items-center gap-2">
      {searchable() ? (
        <SettingsCardSearch
          testID={props.search?.testID ?? (props.testID ? `${props.testID}-search` : undefined)}
          value={props.search?.value ?? ""}
          onChange={(value) => props.search?.onChange(value)}
          placeholder={props.search?.placeholder ?? ""}
          compact
          class="mb-0 min-w-0 flex-1 basis-56"
        />
      ) : null}
      <View class="ms-auto shrink-0 flex-row items-center gap-2">{props.actions}</View>
    </View>
  );
}

export type SettingsBackButtonProps = {
  label: string;
  onClick: () => void;
  testID?: string;
};

export function SettingsBackButton(props: SettingsBackButtonProps) {
  return (
    <Button
      testID={props.testID}
      variant="ghost"
      size="icon"
      class="-ms-2 h-7 w-7 shrink-0"
      onPress={props.onClick}
      accessibilityLabel={props.label}
    >
      <View tooltip={<TooltipContent><Text>{props.label}</Text></TooltipContent>}>
        <Icon name="arrow-left-s" class="size-4" />
      </View>
    </Button>
  );
}

export type SettingsCardIconProps = {
  name: IconName;
  testID?: string;
};

export function SettingsCardIcon(props: SettingsCardIconProps) {
  return <Icon testID={props.testID} name={props.name} class="size-5 text-muted-foreground" />;
}
