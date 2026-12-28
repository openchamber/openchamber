import { effect, keymap, signal, Text, untracked, View } from "nsh";
import type { InputRef, JSX } from "nsh";
import { Input as BaseInput } from "nsh/base";

import { appendKnowledgeDraft, knowledgeFieldKey, knowledgePanelKey, useKnowledgeDraft } from "@/hooks/useKnowledgeDraft";
import type { KnowledgeDraftKind } from "@/hooks/useKnowledgeDraft";
import { useUIStore } from "@/stores/useUIStore";

import { phoneSurface } from "../host/phone-surface";
import { t } from "../lib/i18n";
import { useEmojiPicker } from "../ported/components/emoji/useEmojiPicker";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { InlineDictationButton } from "./inline-dictation-button";
import { FieldEdges } from "./input/input";
import { cardTakesKey } from "./permission-keys";

type InputHolder = { current: InputRef | null };

export type KnowledgeDraft = {
  text: string;
  setText: (text: string) => void;
  takeForAdd: (text: string) => () => void;
  fieldKey: string;
  panelKey: string;
  append: (change: (current: string) => string) => void;
};

export type KnowledgeComposerProps = {
  placeholder: string;
  addLabel: string;
  maxLength: number;
  projectPath: string;
  draftKind: KnowledgeDraftKind;
  multiline?: boolean;
  dictation?: boolean;
  disabled?: boolean;
  onSubmit: (text: string) => Promise<boolean> | boolean;
  extraActions?: JSX.Element;
  draft?: KnowledgeDraft;
  testID?: string;
};

const COUNTER_THRESHOLD = 0.8;
const KNOWLEDGE_ICON_BUTTON_CLASS =
  "h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
const KNOWLEDGE_PHONE_ICON_BUTTON_CLASS =
  "h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function storedDraft(props: { projectPath: string; draftKind: KnowledgeDraftKind }): KnowledgeDraft {
  const stored = useHook(() => useKnowledgeDraft(props.projectPath, props.draftKind));
  const text = signal(untracked(stored).text);
  effect(() => text.set(stored().text));
  return {
    get text() {
      return text();
    },
    setText: (next) => {
      text.set(next);
      untracked(stored).setText(next);
    },
    takeForAdd: (taken) => {
      text.set("");
      return untracked(stored).takeForAdd(taken);
    },
    get fieldKey() {
      return knowledgeFieldKey(stored().identity);
    },
    get panelKey() {
      return knowledgePanelKey(props.projectPath);
    },
    get append() {
      const { identity } = stored();
      return (change: (current: string) => string) => appendKnowledgeDraft(identity, change);
    },
  };
}

export function KnowledgeComposer(props: KnowledgeComposerProps) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const own = storedDraft(props);
  const draft = () => props.draft ?? own;
  const submitting = signal(false);
  const multiline = () => props.multiline ?? false;
  const disabled = () => props.disabled ?? false;

  const normalize = (value: string) => (multiline() ? value : value.replace(/\r?\n/g, " ")).slice(0, props.maxLength);

  const transcriptInto = (append: KnowledgeDraft["append"]) => (spoken: string) =>
    append((current) => normalize(current.trim() ? `${current.trimEnd()} ${spoken}` : spoken));

  const submit = async () => {
    const trimmed = draft().text.trim();
    if (!trimmed || submitting()) return;
    const putBack = draft().takeForAdd(trimmed);
    submitting.set(true);
    try {
      if (!await props.onSubmit(trimmed)) putBack();
    } finally {
      submitting.set(false);
    }
  };

  const text = () => draft().text;
  const fieldText = () => {
    if (phoneSurface()) return "text-[16px] leading-[23px]";
    return isMobile() ? "text-[12.5px] leading-[18px]" : "text-[14px] leading-[21px]";
  };
  const fieldRef: InputHolder = { current: null };
  const emoji = useEmojiPicker(fieldRef, () => !disabled(), {
    value: () => untracked(text),
    get textClass() { return fieldText(); },
  });
  const focused = signal(false);
  const composing = signal(false);
  effect(() => {
    if (!focused() || composing() || disabled() || (multiline() && isMobile())) return;
    const add = () => void submit();
    const chords = (multiline() ? ["alt+enter"] : ["shift+enter", "alt+enter"]).filter((chord) => !cardTakesKey(chord));
    if (chords.length > 0) return keymap.bind(Object.fromEntries(chords.map((chord) => [chord, add])), { when: "always", forFocus: true, overFocused: true });
  });
  const showCounter = () => text().length >= props.maxLength * COUNTER_THRESHOLD;
  const canSend = () => !disabled() && !submitting() && text().trim().length > 0;

  return (
    <View
      testID={props.testID}
      class={cx(
        "group relative flex-row items-end gap-1 py-1 pe-1",
        isMobile() ? "border-b border-edge-muted ps-1" : "rounded-lg bg-field-bg ps-3 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]",
        disabled() && "opacity-50",
      )}
    >
      {isMobile() ? null : <FieldEdges radius={9} />}
      <View class="relative min-w-0 flex-1">
        <BaseInput
          {...emoji.input}
          ref={(ref) => { fieldRef.current = ref; }}
          testID={part(props.testID, "field")}
          multiline
          maxLength={props.maxLength}
          value={text()}
          onFocus={() => {
            emoji.input.onFocus();
            focused.set(true);
          }}
          onBlur={() => {
            emoji.input.onBlur();
            focused.set(false);
            composing.set(false);
          }}
          onCompositionChange={(event) => {
            emoji.input.onCompositionChange?.(event);
            composing.set(event.composing);
          }}
          onChange={(event) => {
            draft().setText(normalize(event.value));
            emoji.input.onChange?.(event);
          }}
          submitBehavior={multiline() && isMobile() ? "newline" : "submit"}
          onSubmit={() => void submit()}
          placeholder={props.placeholder}
          readonly={disabled()}
          disabled={disabled()}
          accessibilityState={{ disabled: disabled() }}
          autoCorrect={multiline()}
          autoComplete="off"
          accessibilityLabel={props.placeholder}
          class={cx(
            fieldText(),
            phoneSurface()
              ? multiline() ? "max-h-[17.5rem]" : "max-h-[8.875rem]"
              : isMobile()
                ? multiline() ? "max-h-[13.75rem]" : "max-h-[7rem]"
                : multiline() ? "max-h-[16rem]" : "max-h-[8.125rem]",
            "min-h-6 w-full min-w-0 bg-transparent py-0.5 text-foreground placeholder:text-muted-foreground",
          )}
        />
        {emoji.picker()}
      </View>
      {showCounter() ? (
        <View testID={part(props.testID, "counter")} class="h-6 shrink-0 flex-row items-center">
          <Text class={cx("text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{`${text().length}/${props.maxLength}`}</Text>
        </View>
      ) : null}
      {props.dictation ?? true ? (
        <InlineDictationButton
          testID={part(props.testID, "dictation")}
          fieldKey={draft().fieldKey}
          panelKey={draft().panelKey}
          onTranscript={transcriptInto(draft().append)}
          disabled={disabled()}
          buttonClassName={phoneSurface() ? KNOWLEDGE_PHONE_ICON_BUTTON_CLASS : KNOWLEDGE_ICON_BUTTON_CLASS}
        />
      ) : null}
      {props.extraActions}
      <View
        testID={part(props.testID, "add")}
        role="button"
        accessibilityLabel={props.addLabel}
        disabled={!canSend()}
        onPress={() => void submit()}
        class={cx(
          "shrink-0 flex-row items-center rounded-md px-1.5 font-medium transition-colors",
          phoneSurface() ? "h-9 min-w-9 text-[16px] leading-[23px]" : "h-6 text-[13.5px] leading-[20px]",
          canSend() ? "text-primary-text hover:bg-interactive-hover" : "text-muted-foreground opacity-50",
        )}
      >
        <Text>{t("rightSidebar.contextNotesTodo.composer.add")}</Text>
      </View>
    </View>
  );
}
