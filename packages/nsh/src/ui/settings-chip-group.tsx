import { effect, inputModality, keymap, Overlay, signal, Text, View, type JSX, type ViewRef } from "nsh";

import { Button } from "./button";
import { cx } from "./class-names";
import { Icon, type IconName } from "./icon";
import { isText, part, touch } from "./settings-section-classes";
import { Tooltip, TooltipContent } from "./tooltip";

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

export const settingsChipClassName = (selected: boolean, selectedClass?: string): string =>
  cx(
    "rounded-md font-normal",
    selected
      ? (selectedClass ??
          `${SETTINGS_RAISED_CLASS} bg-surface-background text-foreground hover:bg-surface-background dark:bg-btn-outline-bg dark:hover:bg-btn-outline-bg`)
      : "text-muted-foreground hover:bg-transparent hover:text-foreground",
  );

function closesOnEscape(open: () => boolean, focused: () => boolean, close: () => void) {
  effect(() => {
    const alsoClosesSettings = !focused();
    if (open()) return keymap.bind("escape", close, { when: "always", overFocused: true, passThrough: alsoClosesSettings });
  });
}

function DisabledChipHint(props: { content: JSX.Element; children: JSX.Element; testID?: string }) {
  const open = signal(false);
  const focused = signal(false);
  const anchor = signal<ViewRef | null>(null);
  const close = () => open.set(false);
  closesOnEscape(open, focused, close);
  return (
    <View
      ref={(node) => anchor.set(node)}
      testID={props.testID}
      focusable
      onPress={() => open.set(true)}
      onFocus={() => {
        focused.set(true);
        if (inputModality() === "keyboard") open.set(true);
      }}
      onBlur={() => {
        focused.set(false);
        close();
      }}
      onMouseLeave={close}
      tooltip={
        <TooltipContent {...CHIP_HINT} open={open()} onOpenChange={(next) => open.set(next)}>
          {props.content}
        </TooltipContent>
      }
      class="flex flex-row"
    >
      {props.children}
      {open() && anchor() ? <Overlay anchor={anchor()} onPressOutside={close} class="pointer-events-none size-0" /> : null}
    </View>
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

const CHIP_HINT = { side: "top", sideOffset: 6, delay: 0, class: "max-w-xs" } as const;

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
        const hintOpen = signal(false);
        const focused = signal(false);
        let chipNode: ViewRef | null = null;
        const closeHint = () => hintOpen.set(false);
        closesOnEscape(hintOpen, focused, closeHint);
        const hinted = () => Boolean(option().tooltip) && !option().disabled;
        const chip = () => (
          <Button
            testID={chipID()}
            variant="ghost"
            size="sm"
            ref={(node) => { chipNode = node; }}
            disabled={option().disabled}
            pressed={selected()}
            class={settingsChipClassName(selected(), option().selectedClass)}
            onPress={() => {
              closeHint();
              chipNode?.focus();
              props.onChange(option().value);
            }}
            onFocus={hinted() ? () => {
              focused.set(true);
              if (inputModality() === "keyboard") hintOpen.set(true);
            } : undefined}
            onBlur={() => {
              focused.set(false);
              closeHint();
            }}
            onMouseLeave={closeHint}
            label={plain() ? String(option().label) : undefined}
          >
            {plain() ? undefined : <ChipContent icon={option().icon} label={option().label} />}
          </Button>
        );
        return (
          <If when={option().tooltip} else={chip()}>
            <If
              when={option().disabled}
              else={
                <Tooltip
                  {...CHIP_HINT}
                  content={option().tooltip}
                  open={touch ? undefined : hintOpen()}
                  onOpenChange={(hovered) => {
                    if (hovered) hintOpen.set(true);
                  }}
                >
                  {chip()}
                </Tooltip>
              }
            >
              <DisabledChipHint content={option().tooltip} testID={part(chipID(), "trigger")}>
                {chip()}
              </DisabledChipHint>
            </If>
          </If>
        );
      }}</Each>
      {props.children}
    </View>
  );
}
