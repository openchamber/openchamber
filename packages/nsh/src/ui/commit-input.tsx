import { effect, keymap, signal, View } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";

import { t } from "../lib/i18n";
import { FieldEdges } from "./input/input";
import { followsSpellcheckSetting } from "./spelling";
import { scaled } from "./root-size";

export type CommitInputProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  disabled?: boolean;
  hasTouchInput?: boolean;
  isMobile?: boolean;
  emojiPicker?: JSX.Element;
  testID?: string;
};

const MIN_HEIGHT = 38;
const MAX_HEIGHT = 200;
const VERTICAL_PADDING = 16;

export function CommitInput(props: CommitInputProps) {
  const autoCorrect = followsSpellcheckSetting(() => props.isMobile || props.hasTouchInput);
  const focused = signal(false);
  const textHeight = signal(0);
  const contentHeight = () => Math.ceil(textHeight()) + scaled(VERTICAL_PADDING);
  const height = () => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, contentHeight()));
  const placeholder = () => props.placeholder ?? t("gitView.commit.messagePlaceholder");

  effect(() => {
    if (!focused() || props.disabled) return;
    const submit = () => props.onSubmit?.();
    return keymap.bind(
      { "ctrl+enter": submit, "cmd+enter": submit, "ctrl+cmd+enter": submit },
      { when: "always", forFocus: true, repeat: true },
    );
  });

  return (
    <>
      <View class={`group relative w-full min-w-0 ${props.disabled ? "opacity-50" : ""}`}>
        <Input
          testID={props.testID}
          accessibilityLabel={placeholder()}
          accessibilityState={{ disabled: props.disabled === true }}
          multiline
          submitBehavior="newline"
          disabled={props.disabled}
          readonly={props.disabled}
          value={props.value}
          placeholder={placeholder()}
          autoCorrect={autoCorrect()}
          autoCapitalize={props.hasTouchInput ? "sentences" : "none"}
          scrollbar={contentHeight() > MAX_HEIGHT}
          onChange={({ value }) => {
            if (!props.disabled) props.onChange(value);
          }}
          onContentSizeChange={({ size }) => textHeight.set(size.height)}
          onFocus={() => focused.set(true)}
          onBlur={() => focused.set(false)}
          class="w-full rounded-[9px] bg-field-bg px-3 py-2 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground placeholder:text-muted-foreground shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
          style={{ height: height() }}
        />
        <FieldEdges radius={9} />
      </View>
      {props.emojiPicker}
    </>
  );
}
