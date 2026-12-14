import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Input as BaseInput } from "nsh/base";

import type { KnowledgeDraftKind } from "@/hooks/useKnowledgeDraft";
import { useUIStore } from "@/stores/useUIStore";

import { phoneSurface } from "../host/phone-surface";
import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { InlineDictationButton } from "./inline-dictation-button";
import { FieldEdges } from "./input/input";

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
  emojiPicker?: JSX.Element;
  testID?: string;
};

const COUNTER_THRESHOLD = 0.8;
const KNOWLEDGE_ICON_BUTTON_CLASS =
  "h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
const KNOWLEDGE_PHONE_ICON_BUTTON_CLASS =
  "h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function localDraft(projectPath: string, kind: KnowledgeDraftKind): KnowledgeDraft {
  const text = signal("");
  return {
    get text() {
      return text();
    },
    setText: (next) => text.set(next),
    takeForAdd: (taken) => {
      text.set("");
      return () => text.set(taken);
    },
    fieldKey: `knowledge:${projectPath}:${kind}`,
    panelKey: `knowledge:${projectPath}`,
    append: (change) => text.set(change(text())),
  };
}

export function KnowledgeComposer(props: KnowledgeComposerProps) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const own = localDraft(props.projectPath, props.draftKind);
  const draft = () => props.draft ?? own;
  const submitting = signal(false);
  const multiline = () => props.multiline ?? false;
  const disabled = () => props.disabled ?? false;

  const normalize = (value: string) => (multiline() ? value : value.replace(/\r?\n/g, " ")).slice(0, props.maxLength);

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
  const showCounter = () => text().length >= props.maxLength * COUNTER_THRESHOLD;
  const canSend = () => !disabled() && !submitting() && text().trim().length > 0;

  return (
    <View
      testID={props.testID}
      class={cx(
        "relative flex-row items-end gap-1 py-1 pe-1",
        isMobile() ? "border-b border-edge-muted ps-1" : "rounded-lg bg-surface-elevated ps-3",
        disabled() && "opacity-50",
      )}
    >
      {isMobile() ? null : <FieldEdges radius={8} />}
      <BaseInput
        testID={part(props.testID, "field")}
        multiline={multiline()}
        value={text()}
        onChange={({ value }) => draft().setText(normalize(value))}
        submitBehavior={multiline() && isMobile() ? "newline" : "submit"}
        onSubmit={() => void submit()}
        placeholder={props.placeholder}
        readonly={disabled()}
        autoCorrect={multiline()}
        autoComplete="off"
        accessibilityLabel={props.placeholder}
        class={cx(
          phoneSurface() ? "text-[16px] leading-[23px]" : isMobile() ? "text-[12.5px] leading-[18px]" : "text-[14px] leading-[24px] md:text-[13.5px] md:leading-[24px]",
          "min-h-6 w-full min-w-0 flex-1 bg-transparent py-0.5 text-foreground placeholder:text-muted-foreground",
          multiline() ? "max-h-[244px]" : "max-h-[124px]",
        )}
      />
      {props.emojiPicker}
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
          onTranscript={(spoken: string) => draft().append((current) => normalize(current.trim() ? `${current.trimEnd()} ${spoken}` : spoken))}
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
