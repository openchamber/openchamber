import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { ShortTextarea } from "./note-field";
import { Tooltip } from "./tooltip";

export type LeadQuestionOption = { label: string; effect?: string };

export type LeadQuestionItem = {
  id: string;
  title: string;
  about: string;
  question: string;
  options: readonly LeadQuestionOption[];
  recommended?: string;
};

export type LeadQuestionDraft = { pick?: string; note: string; noteOpen?: boolean; noteOnly?: boolean };

export type LeadProseProps = { text: string; muted?: boolean };

export type LeadNoteFieldProps = {
  value: string;
  placeholder: string;
  label: string;
  disabled: boolean;
  autoFocus: boolean;
  onNote: (text: string) => void;
};

export type LeadQuestionCardIDs = {
  part: (name: string) => string;
  option: (label: string) => string;
  tooltip: string;
};

const TITLE = "min-w-0 text-[12.5px] leading-[18px] font-medium text-foreground";
const META = "text-[12.5px] leading-[18px]";
const CARD = "rounded-xl bg-oc-tile px-3 py-2.5";
const QUIET = `text-muted-foreground hover:bg-transparent hover:text-foreground ${FOCUS_FILL}`;
const AUTO = { writingDirection: "auto" } as const;

function Prose(props: LeadProseProps) {
  return (
    <SimpleMarkdownRenderer
      content={props.text}
      className={`text-[12.5px] leading-[18px] ${props.muted ? "text-muted-foreground" : "text-foreground"}`}
      enableFileReferences={false}
    />
  );
}

function NoteField(props: LeadNoteFieldProps) {
  return (
    <ShortTextarea
      value={props.value}
      placeholder={props.placeholder}
      aria-label={props.label}
      disabled={props.disabled}
      rows={1}
      autoFocus={props.autoFocus}
      onChange={(event) => props.onNote(event.target.value)}
    />
  );
}

export function AnsweredQuestionCard(props: {
  item: LeadQuestionItem;
  draft: LeadQuestionDraft;
  disabled: boolean;
  onChange?: () => void;
  ids?: LeadQuestionCardIDs;
}) {
  const id = (name: string) => props.ids?.part(name);
  const note = () => props.draft.note.trim();
  const start = () => ({ ...AUTO, textAlign: getInlineStartSide(direction()) });
  return (
    <View testID={id("card")} class={`flex-col gap-0.5 ${CARD}`}>
      <Text testID={id("title")} class={TITLE} style={start()}>{props.item.title}</Text>
      <View class="min-w-0 flex-row items-center gap-2">
        <Icon testID={id("check")} name="checkbox-circle" class="size-3.5 text-status-success" />
        <Text testID={id("answer-pick")} class={`min-w-0 flex-1 ${META} font-medium text-primary-text`} style={start()}>
          {props.draft.pick ?? t("chat.uiBlock.note.label")}
        </Text>
        {props.onChange ? (
          <Button
            testID={id("change")}
            variant="ghost"
            size="xs"
            class={`shrink-0 ${QUIET}`}
            disabled={props.disabled}
            label={t("chat.uiBlock.change")}
            onPress={props.onChange}
          />
        ) : (
          <Text testID={id("sent-label")} class="shrink-0 text-[12px] leading-[17px] text-muted-foreground">{t("chat.uiBlock.sent")}</Text>
        )}
      </View>
      {note() ? (
        <Text testID={id("answer-note")} class={`${META} text-muted-foreground`} style={{ ...AUTO, numberOfLines: 2 }}>{note()}</Text>
      ) : null}
    </View>
  );
}

export function LeadQuestionCard(props: {
  item: LeadQuestionItem;
  origin: string | undefined;
  age: string;
  draft: LeadQuestionDraft | undefined;
  disabled: boolean;
  onPick: (option: string) => void;
  onNote: (note: string) => void;
  onOpenNote: () => void;
  onAnswerWithNote: () => void;
  renderProse?: (props: LeadProseProps) => JSX.Element;
  renderNoteField?: (props: LeadNoteFieldProps) => JSX.Element;
  ids?: LeadQuestionCardIDs;
}) {
  const renderProse = props.renderProse ?? Prose;
  const renderNoteField = props.renderNoteField ?? NoteField;
  const id = (name: string) => props.ids?.part(name);
  const note = () => props.draft?.note ?? "";
  const detailsOpen = signal(false);
  const noteOpen = computed(() => props.draft?.noteOpen === true || note() !== "");
  const noteOpened = signal(false);
  const recommended = props.item.options.find((option) => option.label === props.item.recommended);
  const options = recommended ? [recommended, ...props.item.options.filter((option) => option !== recommended)] : props.item.options;
  const effects = options.filter((option) => option.effect);
  const hasDetails = props.item.about !== "" || effects.length > 0;
  const partOf = (prefix: string, option: LeadQuestionOption) => props.ids ? id(`${prefix}:${props.ids.option(option.label)}`) : undefined;
  const title = <Text testID={id("title")} class={`${TITLE} flex-1`} style={AUTO}>{props.item.title}</Text>;
  const meta = () => (props.origin ? `${t("chat.leadDigest.question.from", { session: props.origin })} · ${props.age}` : props.age);
  const noteField: LeadNoteFieldProps = {
    get value() {
      return note();
    },
    placeholder: t("chat.uiBlock.note.placeholder"),
    label: t("chat.uiBlock.note.on", { question: props.item.title }),
    get disabled() {
      return props.disabled;
    },
    get autoFocus() {
      return noteOpened();
    },
    onNote: (text) => props.onNote(text),
  };

  const optionButton = (option: LeadQuestionOption) => (
    <Button
      testID={partOf("option", option)}
      size="sm"
      variant="outline"
      class={`h-auto min-h-7 max-w-full whitespace-normal py-1 focus-visible:bg-btn-outline-bg-hover ${META}`}
      disabled={props.disabled}
      onPress={() => props.onPick(option.label)}
    >
      <Text class="min-w-0 wrap-anywhere" style={AUTO}>
        {option.label}
        {option === recommended ? <Text class="font-normal text-muted-foreground">{` (${t("chat.leadDigest.recommended")})`}</Text> : null}
      </Text>
    </Button>
  );

  return (
    <View testID={id("card")} class={`flex-col gap-2 ${CARD}`}>
      <View class="flex-col gap-0.5">
        {hasDetails ? (
          <View
            testID={id("title-toggle")}
            role="button"
            accessibilityState={{ expanded: detailsOpen() }}
            class="group min-w-0 flex-row items-start gap-1 focus-visible:bg-interactive-hover"
            onPress={() => detailsOpen.set(!detailsOpen())}
          >
            {title}
            <Icon
              testID={id("chevron")}
              name="arrow-down-s"
              class={`text-muted-foreground transition duration-150 group-hover:text-foreground ${detailsOpen() ? "rotate-180" : ""}`}
            />
          </View>
        ) : <View class="min-w-0 flex-row">{title}</View>}
        <Text testID={id("meta")} class="text-[12px] leading-[17px] text-muted-foreground">{meta()}</Text>
      </View>
      {props.item.question ? renderProse({ text: props.item.question }) : null}
      {hasDetails && detailsOpen() ? (
        <View testID={id("details")} class="flex-col gap-1.5">
          {props.item.about ? renderProse({ text: props.item.about, muted: true }) : null}
          {effects.length > 0 ? (
            <View class={`flex-col gap-0.5 ${META}`}>
              {effects.map((option) => (
                <View testID={partOf("effect", option)} class="flex-row flex-wrap gap-x-1.5">
                  <Text testID={partOf("effect-label", option)} class="text-foreground">{option.label}</Text>
                  <Text testID={partOf("effect-text", option)} class="text-muted-foreground">{option.effect}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      {noteOpen() ? renderNoteField(noteField) : null}
      <View class="flex-row flex-wrap items-center gap-1.5">
        {options.map((option) =>
          option.effect ? (
            <Tooltip side="top" sideOffset={6} class="max-w-xs" testID={props.ids?.tooltip} triggerClass="max-w-full" content={option.effect}>
              {optionButton(option)}
            </Tooltip>
          ) : optionButton(option),
        )}
        {noteOpen() ? (
          <Button
            testID={id("note-only")}
            variant="ghost"
            class={`h-7 px-2.5 ${META} ${QUIET}`}
            disabled={props.disabled || !note().trim()}
            label={t("chat.uiBlock.note.answerOnly")}
            onPress={props.onAnswerWithNote}
          />
        ) : (
          <Button
            testID={id("note-toggle")}
            variant="ghost"
            size="icon"
            class={`size-7 ${QUIET}`}
            accessibilityLabel={t("chat.uiBlock.note.addTo", { question: props.item.title })}
            disabled={props.disabled}
            onPress={() => {
              props.onOpenNote();
              noteOpened.set(true);
            }}
          >
            <Icon name="sticky-note" class="size-3.5" />
          </Button>
        )}
      </View>
    </View>
  );
}
