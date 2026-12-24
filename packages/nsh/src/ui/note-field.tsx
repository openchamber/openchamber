import { effect, keymap, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Textarea } from "./textarea";
import type { TextareaProps } from "./textarea";
import { SurfaceContext } from "./ui-block-tones";

const NOTE_BUTTON = "text-muted-foreground hover:bg-transparent hover:text-foreground";

export type ShortTextareaProps = Omit<TextareaProps, "onChange" | "accessibilityLabel" | "class" | "outerClass"> & {
  "aria-label"?: string;
  className?: string;
  outerClassName?: string;
  maxLength?: number;
  onChange?: (event: { target: { value: string } }) => void;
  onFocus?: () => void;
  onBlur?: () => void;
};

export type NoteFieldProps = {
  value: string;
  disabled: boolean;
  rows: number;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  testID?: string;
};

export type NoteToggleProps = {
  onOpen: () => void;
  testID?: string;
};

export type NoteOnlyButtonProps = {
  note: string;
  disabled?: boolean;
  onAnswer: () => void;
  outline?: boolean;
  className?: string;
  testID?: string;
};

export function ShortTextarea(props: ShortTextareaProps) {
  const draft = signal(props.defaultValue ?? "");
  const value = () => props.value ?? draft();
  const inReply = SurfaceContext() === "reply";
  return (
    <View class="w-full" onFocusIn={() => props.onFocus?.()} onFocusOut={() => props.onBlur?.()}>
      <Textarea
        testID={props.testID}
        value={value()}
        onChange={(next) => {
          const previous = value();
          const limit = props.maxLength ?? 4000;
          if (props.disabled || next === previous || (limit >= 0 && next.length > limit && next.length >= previous.length)) return;
          draft.set(next);
          props.onChange?.({ target: { value: next } });
        }}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        accessibilityLabel={props["aria-label"]}
        disabled={props.disabled}
        hasError={props.hasError}
        simple={props.simple}
        rows={props.rows ?? 2}
        lineHeight={props.lineHeight ?? (inReply ? 23 : undefined)}
        resizedHeight={props.resizedHeight}
        onResizeHeightChange={props.onResizeHeightChange}
        resizeLabel={props.resizeLabel ?? t("textarea.resizeHandleAria")}
        endSlot={props.endSlot}
        class={props.className}
        outerClass={props.outerClassName}
      />
    </View>
  );
}

export function NoteField(props: NoteFieldProps) {
  const focused = signal(false);
  effect(() => {
    if (!focused() || props.disabled || !props.onSubmit) return;
    const submit = () => props.onSubmit?.();
    return keymap.bind({ "ctrl+enter": submit, "meta+enter": submit }, { when: "always", forFocus: true, repeat: true });
  });
  return (
    <ShortTextarea
      testID={props.testID}
      value={props.value}
      placeholder={t("chat.uiBlock.note.placeholder")}
      aria-label={t("chat.uiBlock.note.label")}
      disabled={props.disabled}
      rows={props.rows}
      autoFocus={props.autoFocus}
      onChange={({ target }) => props.onChange(target.value)}
      onFocus={() => focused.set(true)}
      onBlur={() => focused.set(false)}
    />
  );
}

export function NoteToggle(props: NoteToggleProps) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={t("chat.uiBlock.note.add")}
      variant="ghost"
      size="xs"
      class={cx("w-fit px-0!", NOTE_BUTTON)}
      onPress={() => props.onOpen()}
    >
      <Icon name="add" class="size-3.5" />
      <Text>{t("chat.uiBlock.note.add")}</Text>
    </Button>
  );
}

export function NoteOnlyButton(props: NoteOnlyButtonProps) {
  return (
    <Button
      testID={props.testID}
      variant={props.outline ? "outline" : "ghost"}
      class={cx(props.outline ? "w-fit" : NOTE_BUTTON, props.className)}
      disabled={props.disabled || !props.note.trim()}
      onPress={() => props.onAnswer()}
      label={t("chat.uiBlock.note.answerOnly")}
    />
  );
}
