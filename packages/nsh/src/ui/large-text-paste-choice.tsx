import { cleanup, effect, keymap, lifecycle, signal, Text, View } from "nsh";
import type { KeyEvent, ViewRef } from "nsh";

import { reportLettersTaken } from "../host/focus";
import { t } from "../lib/i18n";
import { FLOATING_SHADOW } from "./elevation";

export type LargeTextPasteChoiceAction = "attach" | "inline";
export type LargeTextPasteChoiceKind = "text" | "documents";

export type LargeTextPasteChoiceProps = {
  kind: LargeTextPasteChoiceKind;
  takeFocus: boolean;
  expanded?: boolean;
  onChoose: (action: LargeTextPasteChoiceAction, explicitlyChosen: boolean) => void;
  onTypeThrough: (text: string) => void;
  testID?: string;
};

const LABEL_KEYS = {
  text: {
    title: "chat.chatInput.largeTextPaste.title",
    attach: "chat.chatInput.largeTextPaste.attach",
    inline: "chat.chatInput.largeTextPaste.inline",
  },
  documents: {
    title: "chat.chatInput.documentAttach.title",
    attach: "chat.chatInput.documentAttach.save",
    inline: "chat.chatInput.documentAttach.convert",
  },
} as const;

const BUTTON = "relative shrink-0 rounded-full px-3.5 py-1.5 whitespace-nowrap text-sm font-medium text-surface-elevated-foreground hover:bg-interactive-hover focus:bg-interactive-selection-focus focus:text-interactive-selection-foreground transition-colors duration-150";

export function LargeTextPasteChoice(props: LargeTextPasteChoiceProps) {
  const refs: Partial<Record<LargeTextPasteChoiceAction, ViewRef>> = {};
  let focused: LargeTextPasteChoiceAction = "attach";
  let unbind: (() => void) | undefined;
  const hasKeyboard = signal(false);
  reportLettersTaken(hasKeyboard);
  let restoreFocus = false;
  const label = (part: "title" | LargeTextPasteChoiceAction) => t(LABEL_KEYS[props.kind][part]);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const release = () => {
    hasKeyboard.set(false);
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  effect(() => {
    if (lifecycle() !== "active" || !restoreFocus) return;
    restoreFocus = false;
    if (props.takeFocus) refs[focused]?.focus();
  });

  const focusOther = () => refs[focused === "attach" ? "inline" : "attach"]?.focus();
  const typeSpace = () => props.onTypeThrough(" ");
  const chooseFocused = () => props.onChoose(focused, true);
  const chooseInline = () => props.onChoose("inline", true);
  const bind = () => {
    release();
    hasKeyboard.set(true);
    unbind = keymap.bind({
      left: focusOther,
      right: focusOther,
      "shift+left": focusOther,
      "shift+right": focusOther,
      tab: focusOther,
      "shift+tab": focusOther,
      enter: chooseFocused,
      "shift+enter": chooseFocused,
      escape: chooseInline,
      "shift+escape": chooseInline,
      space: typeSpace,
      "shift+space": typeSpace,
    }, { when: props.takeFocus ? "always" : undefined, forFocus: true, overFocused: true, repeat: true });
  };
  // A programmatic focus on the native button does not always deliver the focus-in event, so bind
  // the keys for the whole choice when it takes focus (React's choice keeps focus until it closes).
  effect(() => {
    if (!props.takeFocus) return;
    refs.attach?.focus();
    bind();
    return release;
  });
  const leave = () => {
    release();
    if (!props.takeFocus) return;
    if (lifecycle() === "active") props.onChoose("inline", false);
    else restoreFocus = true;
  };
  const keyDown = ({ key, modifiers }: KeyEvent) => {
    if (modifiers.control || modifiers.platform || modifiers.alt) {
      if (key === "Tab" || key === "ArrowLeft" || key === "ArrowRight") focusOther();
      if (key === "Enter") chooseFocused();
      if (key === "Escape") chooseInline();
      return;
    }
    if (key.length === 1 && key !== " ") props.onTypeThrough(key);
  };

  const button = (action: LargeTextPasteChoiceAction) => (
    <View
      testID={id(action)}
      ref={(node) => { refs[action] = node; }}
      role="button"
      focusable
      accessibilityLabel={label(action)}
      class={BUTTON}
      onFocus={() => { focused = action; }}
      onPress={() => props.onChoose(action, true)}
    >
      <Text>{label(action)}</Text>
      <View
        class="absolute inset-0"
        focusable={false}
        accessible={false}
        onPress={() => props.onChoose(action, true)}
      />
    </View>
  );

  return (
    <View
      testID={props.testID}
      role="group"
      accessibilityLabel={label("title")}
      class={`absolute start-3 z-50 ${props.expanded ? "top-2" : "bottom-full mb-2"} flex-row items-center whitespace-nowrap rounded-full p-1 bg-oc-glass-popover antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
      captureKeys="text"
      onFocusIn={bind}
      onFocusOut={leave}
      onKeyDown={keyDown}
    >
      {button("attach")}
      <View testID={id("divider")} class="mx-0.5 h-5 w-px shrink-0 bg-interactive-border" />
      {button("inline")}
    </View>
  );
}
