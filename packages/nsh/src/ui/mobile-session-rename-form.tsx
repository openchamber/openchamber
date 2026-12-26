import { computed, effect, Image, keymap, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import type { useSessionAiRenameAction } from "@/components/session/useSessionAiRenameAction";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { icons } from "./icons";
import type { IconName } from "./icons";

export type MobileSessionRenameFormProps = {
  initialTitle: string;
  indent: number;
  className?: string;
  inTitleLine?: boolean;
  aiRename?: ReturnType<typeof useSessionAiRenameAction>;
  placeholder?: string;
  onSubmit: (title: string) => void;
  onCancel: () => void;
  testID?: string;
};

function RenameAction(props: {
  icon: IconName;
  label: string;
  hint?: string;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
  buttonSize: "size-6" | "size-8";
  iconSize: "size-3.5" | "size-4";
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityDescription={props.hint}
      disabled={props.disabled}
      onPress={props.onPress}
      tooltip={props.hint ? (
        <Text class="rounded-md bg-popover px-2 py-1 text-[12px] leading-[17px] text-popover-foreground">{props.hint}</Text>
      ) : undefined}
      class={cx(props.buttonSize, "shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:bg-interactive-hover disabled:opacity-40")}
    >
      <Image
        testID={props.testID ? `${props.testID}-icon` : undefined}
        src={icons[props.icon]}
        accessibilityElementsHidden
        class={cx(props.iconSize, "tint-current")}
      />
    </View>
  );
}

export function MobileSessionRenameForm(props: MobileSessionRenameFormProps) {
  const value = signal(props.initialTitle);
  const focused = signal(false);
  const composing = signal(false);
  const selectOnFocus = signal(true);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const classes = computed(() => {
    const root = new Set(props.className?.split(/\s+/));
    const buttonSize = root.delete("[&_button]:size-6") || props.inTitleLine ? "size-6" : "size-8";
    const iconSize = root.delete("[&_button>svg]:size-3.5") || props.inTitleLine ? "size-3.5" : "size-4";
    if (root.delete("typography-ui-label")) root.add("text-[13.5px] leading-[20px]");
    if (root.delete("h-[1lh]")) root.add("h-5");
    const className = cx("min-w-0 flex-1 flex-row items-center gap-2", root.has("pe-0") ? "" : "pe-2",
      root.has("h-5") ? "" : "h-9", [...root].join(" "));
    return { className, buttonSize, iconSize } as const;
  });

  const commit = (title: string) => {
    const next = title.trim();
    if ((!next && props.aiRename) || next === props.initialTitle.trim()) {
      props.onCancel();
      return;
    }
    props.onSubmit(next);
  };

  effect(() => {
    if (!focused() || composing()) return;
    return keymap.bind({
      enter: () => commit(value()),
      escape: () => props.onCancel(),
    }, { when: "always", forFocus: true, overFocused: true });
  });

  return (
    <View
      testID={props.testID}
      class={classes().className}
      style={{ paddingStart: props.indent }}
    >
      <Input
        testID={id("input")}
        role="textbox"
        accessibilityLabel={t("sessions.sidebar.session.rename.save")}
        placeholder={props.placeholder ?? t("sessions.sidebar.session.menu.rename")}
        autoFocus
        selectTextOnFocus={selectOnFocus()}
        returnKeyType="done"
        submitBehavior="submit"
        value={value()}
        onChange={({ value: title }) => value.set(title)}
        onFocus={() => focused.set(true)}
        onBlur={() => {
          focused.set(false);
          composing.set(false);
          selectOnFocus.set(false);
        }}
        onCompositionChange={({ composing: active }) => composing.set(active)}
        onSubmit={({ text }) => {
          if (!composing()) commit(text);
        }}
        class="h-[23px] min-w-0 min-h-0 flex-1 bg-transparent text-[16px] leading-[23px] text-foreground outline-none placeholder:text-muted-foreground"
      />
      {props.aiRename ? (
        <RenameAction
          testID={id("ai")}
          icon="ai-generate-2"
          label={t("sessions.aiRename.action")}
          hint={props.aiRename?.hint}
          disabled={props.aiRename?.disabled}
          buttonSize={classes().buttonSize}
          iconSize={classes().iconSize}
          onPress={() => {
            const action = props.aiRename;
            if (!action || action.disabled) return;
            action.run();
            props.onCancel();
          }}
        />
      ) : null}
      <RenameAction
        testID={id("save")}
        icon="check"
        label={t("sessions.sidebar.session.rename.save")}
        buttonSize={classes().buttonSize}
        iconSize={classes().iconSize}
        onPress={() => commit(value())}
      />
      <RenameAction
        testID={id("cancel")}
        icon="close"
        label={t("sessions.sidebar.session.rename.cancel")}
        buttonSize={classes().buttonSize}
        iconSize={classes().iconSize}
        onPress={() => props.onCancel()}
      />
    </View>
  );
}
