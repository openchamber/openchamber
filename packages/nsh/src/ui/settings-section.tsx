import { computed, context, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import type { SettingsSearchAvailabilityContext } from "@/lib/settings/search";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { Icon, type IconName } from "./icon";
import { Radio } from "./radio";
import { settingsAnchor } from "./settings-anchors";
import { SettingsInfoHint } from "./settings-info-hint";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

const SETTINGS_TRIGGER_WIDTH_CLASS = "w-fit max-w-[216px]";

export const SETTINGS_SELECT_TRIGGER_CLASS = SETTINGS_TRIGGER_WIDTH_CLASS;

export const SETTINGS_SELECT_ROW_TRIGGER_CLASS = SETTINGS_TRIGGER_WIDTH_CLASS;

export const SETTINGS_NUMBER_INPUT_CLASS = "text-[13.5px] leading-[20px] w-[131px]";

export const SETTINGS_ICON_BUTTON_CLASS = "h-8 w-8 px-0 text-muted-foreground hover:text-foreground";

export const SETTINGS_CONTROL_CLUSTER_CLASS = "w-full max-w-[24rem]";

export const SETTINGS_NUMBER_STEPPER_ROW_CLASS = "flex flex-row w-full min-w-0 items-center gap-2";

export const SETTINGS_NUMBER_UNIT_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] shrink-0 text-muted-foreground tabular-nums";

export const SETTINGS_FIELDS_STACK_CLASS = "flex flex-col gap-4";

export const SETTINGS_OPTION_STACK_CLASS = "flex flex-col gap-1.5";

export const SETTINGS_PAGE_TITLE_CLASS = "text-[17px] leading-[1.25] font-semibold tracking-[-0.01em] text-muted-foreground";

export const SETTINGS_SECTION_TITLE_CLASS = "text-[14px] leading-[1.2] max-[1025px]:pointer-coarse:text-[15px] font-semibold text-foreground";

const SETTINGS_GROUP_TITLE_CLASS = "text-[13.5px] leading-[1.2] max-[1025px]:pointer-coarse:text-[14px] font-medium text-foreground";

export const SETTINGS_FIELD_LABEL_CLASS = "text-[13.5px] leading-[1.2] max-[1025px]:pointer-coarse:text-[14px] font-normal text-foreground";

export const SETTINGS_DESCRIPTION_CLASS = "text-[12.5px] leading-[1.5] max-[1025px]:pointer-coarse:text-[14px] font-normal text-muted-foreground";

export const SETTINGS_HELPER_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

export const SETTINGS_CALLOUT_TITLE_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground";

export const SETTINGS_BRAND_TITLE_CLASS = "text-[14px] leading-[1.2] max-[1025px]:pointer-coarse:text-[15px] font-semibold text-foreground";

const RADIO_LABEL_CLASS = "text-[13.5px] leading-[1.2] max-[1025px]:pointer-coarse:text-[14px] font-normal text-foreground";

const isText = (node: JSX.Element): node is JSX.Element & (string | number) => Object(node) instanceof String || Object(node) instanceof Number;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

type InfoTestIDs = {
  infoTestID?: string;
  infoPopupTestID?: string;
};

function Info(props: InfoTestIDs & { testID: string | undefined; children: JSX.Element }) {
  return () => (
    <SettingsInfoHint
      testID={part(props.testID, "info")}
      triggerTestID={props.infoTestID}
      popupTestID={props.infoPopupTestID ?? part(props.infoTestID, "popup")}
    >
      {props.children}
    </SettingsInfoHint>
  );
}

function Content(props: { node: JSX.Element; class?: string; testID?: string }) {
  return () =>
    isText(props.node) ? (
      <Text testID={props.testID} class={props.class}>
        {String(props.node)}
      </Text>
    ) : (
      <View testID={props.testID} class={props.class}>
        {props.node}
      </View>
    );
}

export type SettingsBadgeProps = {
  children: JSX.Element;
  testID?: string;
};

export function SettingsBadge(props: SettingsBadgeProps) {
  return () => (
    <View testID={props.testID} class="shrink-0 self-center rounded bg-status-warning/10 px-1 pb-px">
      <Content node={props.children} class="text-[12px] leading-[12px] text-status-warning" />
    </View>
  );
}

type SettingsAvailability = {
  isAvailable: (anchorId: string) => boolean;
  isNew: (anchorId: string) => boolean;
};

const SettingsAvailabilityContext = context<SettingsAvailability | null>(null);

export type SettingsAvailabilityProviderProps = {
  value: SettingsSearchAvailabilityContext | null;
  isSettingsAnchorAvailable?: (anchorId: string) => boolean;
  isNewSetting?: (anchorId: string) => boolean;
  children?: JSX.Element;
};

export function SettingsAvailabilityProvider(props: SettingsAvailabilityProviderProps) {
  return () => (
    <SettingsAvailabilityContext.Provider
      value={
        props.value
          ? {
              isAvailable: (anchorId) => props.isSettingsAnchorAvailable?.(anchorId) ?? false,
              isNew: (anchorId) => props.isNewSetting?.(anchorId) ?? false,
            }
          : null
      }
    >
      {props.children}
    </SettingsAvailabilityContext.Provider>
  );
}

export type SettingsAnchorGateProps = {
  id: string;
  children: JSX.Element;
};

export function SettingsAnchorGate(props: SettingsAnchorGateProps) {
  return () => {
    const availability = SettingsAvailabilityContext();
    return availability && availability.isAvailable(props.id) ? props.children : null;
  };
}

export type SettingsNewBadgeProps = {
  items: readonly (string | undefined)[];
  testID?: string;
};

export function SettingsNewBadge(props: SettingsNewBadgeProps) {
  return () => {
    const availability = SettingsAvailabilityContext();
    if (!availability || !props.items.some((item) => item != null && availability.isNew(item) && availability.isAvailable(item))) return null;
    return <SettingsBadge testID={props.testID}>{t("settings.view.badge.new")}</SettingsBadge>;
  };
}

export type SettingsSectionProps = {
  title?: JSX.Element;
  description?: JSX.Element;
  titleAccessory?: JSX.Element;
  info?: JSX.Element;
  headerAction?: JSX.Element;
  children: JSX.Element;
  divider?: boolean;
  class?: string;
  contentClass?: string;
  settingsItem?: string;
  testID?: string;
} & InfoTestIDs;

export function SettingsSection(props: SettingsSectionProps) {
  const anchor = settingsAnchor(() => props.settingsItem);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const title = computed(() => props.title);
  const description = computed(() => props.description);
  const info = computed(() => props.info);
  const headerAction = computed(() => props.headerAction);
  return (
    <View ref={anchor.ref} testID={props.testID} class={cx("flex flex-col gap-5 pt-10 first:pt-0", props.divider && "border-t border-oc-edge", props.class, anchor.highlightClass())}>
      <If when={title() != null || description() != null || headerAction() != null || info() != null}>
        <View testID={part(props.testID, "header")} class="flex flex-row items-start justify-between gap-3">
          <View class="flex min-w-0 shrink flex-col gap-1">
            <If when={title() != null}>
              <View
                testID={part(props.testID, "title-row")}
                class={cx("flex flex-row flex-wrap content-center items-center gap-x-2 gap-y-1", headerAction() != null && "min-h-7")}
              >
                {isText(title()) ? (
                  <Text testID={part(props.testID, "title")} role="header" accessibilityLevel={2} class={cx(isMobile() ? "text-[15px] leading-[1.2] font-semibold text-foreground" : SETTINGS_SECTION_TITLE_CLASS, "max-w-full")}>
                    {String(title())}
                  </Text>
                ) : (
                  title()
                )}
                <SettingsNewBadge testID={part(props.testID, "new")} items={[props.settingsItem]} />
                {props.titleAccessory}
                <If when={info() != null}>
                  <Info testID={props.testID} infoTestID={props.infoTestID} infoPopupTestID={props.infoPopupTestID}>
                    {info()}
                  </Info>
                </If>
              </View>
            </If>
            <If when={description() != null}>
              <Content node={description()} class={SETTINGS_DESCRIPTION_CLASS} testID={part(props.testID, "description")} />
            </If>
          </View>
          <If when={headerAction()}>
            <View testID={part(props.testID, "action")} class="shrink-0">
              {headerAction()}
            </View>
          </If>
        </View>
      </If>
      <View testID={part(props.testID, "content")} class={cx(props.contentClass)}>
        {props.children}
      </View>
    </View>
  );
}

export type SettingsTwoColumnProps = {
  children: JSX.Element;
  class?: string;
  testID?: string;
};

export function SettingsTwoColumn(props: SettingsTwoColumnProps) {
  return () => (
    <View testID={props.testID} class={cx("grid grid-cols-1 gap-6 @3xl:grid-cols-2 @3xl:gap-10", props.class)}>
      {props.children}
    </View>
  );
}

export type SettingsGroupTitleProps = {
  children: JSX.Element;
  class?: string;
  as?: "h2" | "h3" | "div";
  testID?: string;
};

export function SettingsGroupTitle(props: SettingsGroupTitleProps) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  return () => {
    const tag = props.as ?? "h3";
    const heading = tag === "div" ? {} : { role: "header" as const, accessibilityLevel: tag === "h2" ? 2 : 3 };
    const classes = cx(isMobile() ? "text-[14px] leading-[1.2] font-medium text-foreground" : SETTINGS_GROUP_TITLE_CLASS, props.class);
    return isText(props.children) ? (
      <Text testID={props.testID} class={classes} {...heading}>
        {String(props.children)}
      </Text>
    ) : (
      <View testID={props.testID} class={classes} {...heading}>
        {props.children}
      </View>
    );
  };
}

export type SettingsControlGroupProps = {
  title?: JSX.Element;
  description?: JSX.Element;
  info?: JSX.Element;
  children: JSX.Element;
  class?: string;
  contentClass?: string;
  settingsItem?: string;
  testID?: string;
};

export function SettingsControlGroup(props: SettingsControlGroupProps) {
  const anchor = settingsAnchor(() => props.settingsItem);
  const title = computed(() => props.title);
  const description = computed(() => props.description);
  const info = computed(() => props.info);
  return (
    <View ref={anchor.ref} testID={props.testID} class={cx("flex flex-col gap-2", props.class, anchor.highlightClass())}>
      <If when={title() != null || description() != null || info() != null}>
        <View testID={part(props.testID, "header")} class="flex flex-col gap-0.5">
          <If when={title() != null}>
            <View testID={part(props.testID, "title-row")} class="flex flex-row items-center gap-1.5">
              <SettingsGroupTitle testID={part(props.testID, "title")}>{title()}</SettingsGroupTitle>
              <SettingsNewBadge testID={part(props.testID, "new")} items={[props.settingsItem]} />
              <If when={info() != null}>
                <SettingsInfoHint testID={part(props.testID, "info")}>{info()}</SettingsInfoHint>
              </If>
            </View>
          </If>
          <If when={description() != null}>
            <Content node={description()} class={SETTINGS_HELPER_CLASS} testID={part(props.testID, "description")} />
          </If>
        </View>
      </If>
      <View testID={part(props.testID, "content")} class={cx(props.contentClass)}>
        {props.children}
      </View>
    </View>
  );
}

export type SettingsStackedFieldProps = {
  label: JSX.Element;
  description?: JSX.Element;
  info?: JSX.Element;
  descriptionPlacement?: "before" | "after";
  children: JSX.Element;
  settingsItem?: string;
  class?: string;
  controlClass?: string;
  testID?: string;
};

export function SettingsStackedField(props: SettingsStackedFieldProps) {
  const anchor = settingsAnchor(() => props.settingsItem);
  const label = computed(() => props.label);
  const description = computed(() => props.description);
  const info = computed(() => props.info);
  const placement = () => props.descriptionPlacement ?? "before";
  return (
    <View ref={anchor.ref} testID={props.testID} class={cx("flex flex-col gap-2", props.class, anchor.highlightClass())}>
      <View testID={part(props.testID, "header")} class="flex flex-col gap-0.5">
        <View testID={part(props.testID, "label-row")} class="flex flex-row items-center gap-1.5">
          <Content node={label()} class={`min-w-0 shrink ${SETTINGS_FIELD_LABEL_CLASS}`} testID={part(props.testID, "label")} />
          <SettingsNewBadge testID={part(props.testID, "new")} items={[props.settingsItem]} />
          <If when={info() != null}>
            <SettingsInfoHint testID={part(props.testID, "info")}>{info()}</SettingsInfoHint>
          </If>
        </View>
        <If when={description() != null && placement() === "before"}>
          <Content node={description()} class={SETTINGS_HELPER_CLASS} testID={part(props.testID, "description")} />
        </If>
      </View>
      <View testID={part(props.testID, "control")} class={cx("flex flex-row min-w-0 max-w-[24rem] items-center gap-2", props.controlClass)}>
        {props.children}
      </View>
      <If when={description() != null && placement() === "after"}>
        <Content node={description()} class={SETTINGS_HELPER_CLASS} testID={part(props.testID, "description")} />
      </If>
    </View>
  );
}

export type SettingsFieldRowProps = {
  label: JSX.Element;
  description?: JSX.Element;
  info?: JSX.Element;
  children: JSX.Element;
  settingsItem?: string;
  class?: string;
  controlClass?: string;
  labelAccessory?: JSX.Element;
  alignEnd?: boolean;
  testID?: string;
} & InfoTestIDs;

export function SettingsFieldRow(props: SettingsFieldRowProps) {
  const anchor = settingsAnchor(() => props.settingsItem);
  const label = computed(() => props.label);
  const description = computed(() => props.description);
  const info = computed(() => props.info);
  return (
    <View
      ref={anchor.ref}
      testID={props.testID}
      class={cx("flex flex-col gap-2 py-1 @xl:flex-row @xl:items-center @xl:gap-8", props.class, anchor.highlightClass())}
    >
      <View testID={part(props.testID, "label-column")} class="min-w-0 shrink @xl:w-56 @xl:shrink-0">
        <View testID={part(props.testID, "label-row")} class="flex flex-row min-w-0 items-center gap-1.5">
          {isText(label()) ? (
            <Text testID={part(props.testID, "label")} class={cx("min-w-0 shrink truncate", SETTINGS_FIELD_LABEL_CLASS)}>
              {String(label())}
            </Text>
          ) : (
            <View testID={part(props.testID, "label")} class={cx("min-w-0 shrink overflow-hidden", SETTINGS_FIELD_LABEL_CLASS)}>
              {label()}
            </View>
          )}
          <SettingsNewBadge testID={part(props.testID, "new")} items={[props.settingsItem]} />
          {props.labelAccessory}
          <If when={info() != null}>
            <Info testID={props.testID} infoTestID={props.infoTestID} infoPopupTestID={props.infoPopupTestID}>
              {info()}
            </Info>
          </If>
        </View>
        <If when={description() != null}>
          <Content node={description()} class={cx(SETTINGS_HELPER_CLASS, "mt-0.5")} testID={part(props.testID, "description")} />
        </If>
      </View>
      <View
        testID={part(props.testID, "control")}
        class={cx(
          "flex flex-row min-w-0 flex-1 items-center gap-2 @xl:w-fit @xl:flex-none",
          (props.alignEnd ?? true) && "@xl:justify-end",
          props.controlClass,
        )}
      >
        {props.children}
      </View>
    </View>
  );
}

export type SettingsInsetProps = {
  children: JSX.Element;
  class?: string;
  settingsItem?: string;
  testID?: string;
};

export function SettingsInset(props: SettingsInsetProps) {
  const anchor = settingsAnchor(() => props.settingsItem);
  return () => (
    <View ref={anchor.ref} testID={props.testID} class={cx("pt-4", props.class, anchor.highlightClass())}>
      {props.children}
    </View>
  );
}

export type SettingsCheckboxRowProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: JSX.Element;
  description?: JSX.Element;
  disabled?: boolean;
  ariaLabel?: string;
  settingsItem?: string;
  class?: string;
  labelAccessory?: JSX.Element;
  info?: JSX.Element;
  footer?: JSX.Element;
  testID?: string;
  controlTestID?: string;
} & InfoTestIDs;

export function SettingsCheckboxRow(props: SettingsCheckboxRowProps) {
  const anchor = settingsAnchor(() => props.settingsItem);
  return () => {
    const { onChange, label, description, disabled = false, ariaLabel, settingsItem, labelAccessory, info, footer, testID } = props;
    let node: ViewRef | null = null;
    const toggle = () => {
      if (disabled) return;
      node?.focus();
      onChange(!props.checked);
    };
    const hasDescription = description != null;
    const row = (
      <View
        ref={(next) => {
          node = next;
          if (footer == null) anchor.ref(next);
        }}
        testID={footer == null ? testID : part(testID, "row")}
        role="button"
        accessibilityState={{ pressed: props.checked, disabled }}
        disabled={disabled}
        onPress={toggle}
        class={cx("group flex flex-row gap-2 py-0.5 focus-visible:bg-interactive-hover max-[1025px]:pointer-coarse:min-h-9", hasDescription ? "items-start" : "items-center", props.class, footer == null && anchor.highlightClass())}
      >
        <View class={hasDescription ? "mt-0.5 self-start" : "self-center"}>
          <Checkbox testID={props.controlTestID ?? part(testID, "checkbox")} checked={props.checked} onChange={onChange} disabled={disabled} ariaLabel={ariaLabel} />
        </View>
        <View class="flex min-w-0 shrink flex-col">
          <View testID={part(testID, "label-row")} class="flex flex-row min-w-0 items-center gap-1.5">
            <Content node={label} class={cx(SETTINGS_FIELD_LABEL_CLASS, "shrink", disabled && "opacity-60")} testID={part(testID, "label")} />
            <SettingsNewBadge testID={part(testID, "new")} items={[settingsItem]} />
            {labelAccessory}
            {info != null ? (
              <Info testID={testID} infoTestID={props.infoTestID} infoPopupTestID={props.infoPopupTestID}>
                {info}
              </Info>
            ) : null}
          </View>
          {hasDescription ? <Content node={description} class={SETTINGS_HELPER_CLASS} testID={part(testID, "description")} /> : null}
        </View>
      </View>
    );
    if (footer == null) return row;
    return (
      <View ref={anchor.ref} testID={testID} class={anchor.highlightClass()}>
        {row}
        <View testID={part(testID, "footer")} class="ps-6">
          {footer}
        </View>
      </View>
    );
  };
}

export type SettingsRadioOptionProps = {
  selected: boolean;
  onSelect: () => void;
  label: JSX.Element;
  description?: JSX.Element;
  ariaLabel?: string;
  disabled?: boolean;
  class?: string;
  testID?: string;
  controlTestID?: string;
};

export function SettingsRadioOption(props: SettingsRadioOptionProps) {
  return () => {
    const { selected, onSelect, label, description, ariaLabel, disabled = false, testID } = props;
    return (
      <View
        testID={testID}
        role="button"
        accessibilityState={{ pressed: selected, disabled }}
        disabled={disabled}
        onPress={() => {
          if (!disabled) onSelect();
        }}
        class={cx("flex flex-row gap-2 py-0.5 max-[1025px]:pointer-coarse:min-h-9", description != null ? "items-start" : "items-center", disabled && "opacity-60", props.class)}
      >
        <View class={description != null ? "mt-0.5 self-start" : "self-center"}>
          <Radio testID={props.controlTestID ?? part(testID, "radio")} checked={selected} onChange={onSelect} disabled={disabled} accessibilityLabel={ariaLabel} />
        </View>
        <View class="flex min-w-0 shrink flex-col">
          <Content node={label} class={RADIO_LABEL_CLASS} testID={part(testID, "label")} />
          {description != null ? <Content node={description} class={SETTINGS_HELPER_CLASS} testID={part(testID, "description")} /> : null}
        </View>
      </View>
    );
  };
}

export type SettingsRadioGroupProps = {
  accessibilityLabel: string;
  children: JSX.Element;
  class?: string;
  testID?: string;
};

export function SettingsRadioGroup(props: SettingsRadioGroupProps) {
  return () => (
    <View testID={props.testID} role="radiogroup" accessibilityLabel={props.accessibilityLabel} class={cx(SETTINGS_OPTION_STACK_CLASS, props.class)}>
      {props.children}
    </View>
  );
}

export type SettingsChipOption<T extends string> = {
  value: T;
  label: JSX.Element;
  icon?: IconName;
  disabled?: boolean;
  selectedClass?: string;
  tooltip?: JSX.Element;
  testID?: string;
};

export type SettingsChipGroupProps<T extends string> = {
  value: T;
  options: Array<SettingsChipOption<T>>;
  onChange: (value: T) => void;
  class?: string;
  accessibilityLabel?: string;
  children?: JSX.Element;
  testID?: string;
};

export const SETTINGS_RAISED_CLASS =
  "inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

const settingsChipClassName = (selected: boolean, selectedClass?: string): string =>
  cx(
    "rounded-md font-normal",
    selected
      ? (selectedClass ??
          `${SETTINGS_RAISED_CLASS} bg-surface-background text-foreground hover:bg-surface-background dark:bg-btn-outline-bg dark:hover:bg-btn-outline-bg`)
      : "text-muted-foreground hover:bg-transparent hover:text-foreground",
  );

function ChipTooltip(props: { disabled?: boolean; content: JSX.Element; children: JSX.Element; testID?: string }) {
  const open = signal(false);
  return () =>
    props.disabled ? (
      <Tooltip
        content={props.content}
        side="top"
        sideOffset={6}
        delay={0}
        class="max-w-xs"
        hold={false}
        open={open() ? true : undefined}
        onOpenChange={(next) => open.set(next)}
      >
        <TooltipPressable testID={props.testID} focusable onPress={() => open.set(true)} class="flex flex-row">
          {props.children}
        </TooltipPressable>
      </Tooltip>
    ) : (
      <Tooltip content={props.content} side="top" sideOffset={6} delay={0} class="max-w-xs">
        {props.children}
      </Tooltip>
    );
}

function ChipContent(props: { icon?: IconName; label: JSX.Element }) {
  return () => (
    <>
      {props.icon ? <Icon name={props.icon} class="size-3.5" /> : null}
      {isText(props.label) ? <Text>{String(props.label)}</Text> : props.label}
    </>
  );
}

export function SettingsChipGroup<T extends string>(props: SettingsChipGroupProps<T>) {
  return (
    <View
      testID={props.testID}
      role="group"
      accessibilityLabel={props.accessibilityLabel}
      class={cx("flex flex-row max-w-full flex-wrap items-center self-start gap-0.5 rounded-lg bg-foreground/4 p-0.5", props.class)}
    >
      <Each of={props.options} key={(option) => option.value}>{(option) => {
        const selected = () => props.value === option().value;
        const chipID = () => option().testID ?? part(props.testID, `chip-${option().value}`);
        const plain = () => !option().icon && isText(option().label);
        const chip = () => (
          <Button
            testID={chipID()}
            variant="ghost"
            size="sm"
            disabled={option().disabled}
            pressed={selected()}
            class={settingsChipClassName(selected(), option().selectedClass)}
            onPress={() => props.onChange(option().value)}
            label={plain() ? String(option().label) : undefined}
          >
            {plain() ? undefined : <ChipContent icon={option().icon} label={option().label} />}
          </Button>
        );
        return (
          <If when={option().tooltip} else={chip()}>
            <ChipTooltip disabled={option().disabled} content={option().tooltip} testID={part(chipID(), "trigger")}>
              {chip()}
            </ChipTooltip>
          </If>
        );
      }}</Each>
      {props.children}
    </View>
  );
}
