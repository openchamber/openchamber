import { computed, Image, signal, View } from "nsh";
import { Input, TextView } from "nsh/base";

import { t } from "../../src/lib/i18n";
import { DROPDOWN_MENU_POPUP_CLASS } from "../../src/ui/dropdown-menu/dropdown-menu";
import { Edge } from "../../src/ui/edge";
import {
  AnsweredQuestionCard,
  LeadQuestionCard,
  type LeadNoteFieldProps,
  type LeadProseProps,
  type LeadQuestionCardIDs,
  type LeadQuestionDraft,
} from "../../src/ui/lead-question-card";
import {
  leadQuestionCardFixture as fixture,
  leadQuestionCardItems as items,
  leadQuestionCardPart as part,
  type LeadQuestionCardAge,
  type LeadQuestionCardItem,
} from "../../src/ui/lead-question-card.states";
import resizeGlyph from "../../src/ui/textarea-resize.svg";
import { probe } from "../probe";

type Drafts = ReadonlyMap<string, LeadQuestionDraft>;

const NOTE_MAX_LENGTH = 4000;

const initialDrafts = (): Drafts => new Map(items.flatMap((item) => (item.draft ? [[item.id, item.draft] as const] : [])));

const isDecided = (draft: LeadQuestionDraft | undefined) => draft?.pick !== undefined || draft?.noteOnly === true;

const ageText = (age: LeadQuestionCardAge) => {
  switch (age.key) {
    case "common.relative.justNow":
      return t(age.key);
    case "common.relative.minutesAgoShort":
      return t(age.key, { count: age.count });
    case "common.relative.hoursAgoShort":
      return t(age.key, { count: age.count });
  }
};

const idsOf = (item: LeadQuestionCardItem): LeadQuestionCardIDs => ({
  part: (name) => part(item.scope, name),
  option: (label) => item.options.find((option) => option.label === label)?.id ?? label,
  tooltip: fixture.tooltipId,
});

function FixtureProse(props: { prose: LeadProseProps; item: LeadQuestionCardItem }) {
  return (
    <TextView
      testID={part(props.item.scope, props.prose.muted ? "about" : "question")}
      class="text-[14px] leading-[23px] text-markdown-prose"
      markdown={props.prose.text}
    />
  );
}

function FixtureNoteField(props: { field: LeadNoteFieldProps; item: LeadQuestionCardItem }) {
  const field = props.field;
  return (
    <View
      testID={part(props.item.scope, "note-field")}
      disabled={field.disabled}
      class="group relative w-full flex-col gap-2 rounded-xl bg-field-bg pb-2.5 hover:bg-field-bg-hover focus-within:bg-field-bg dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] disabled:opacity-50"
    >
      <Input
        testID={part(props.item.scope, "note")}
        multiline
        value={field.value}
        onChange={({ value }) => field.onNote(value)}
        placeholder={field.placeholder}
        accessibilityLabel={field.label}
        readonly={field.disabled}
        autoFocus={field.autoFocus}
        maxLength={NOTE_MAX_LENGTH}
        autoCorrect={false}
        autoCapitalize="none"
        class={`min-h-10 w-full bg-transparent ps-3 pe-2.5 pt-2.5 text-[14px] leading-[21px] ${
          field.disabled ? "text-field-text-disabled placeholder:text-field-text-disabled" : "text-foreground placeholder:text-muted-foreground"
        }`}
      />
      <View class="h-3 flex-row justify-end pe-2.5">
        <Image src={resizeGlyph} class="size-3 tint-current text-muted-foreground" accessibilityElementsHidden />
      </View>
      <Edge
        radius={12}
        class="border-foreground/16 dark:border-foreground/14 group-focus-within:border-[1px] group-focus-within:border-foreground/26"
      />
    </View>
  );
}

function QuestionSlot(props: { item: LeadQuestionCardItem; drafts: () => Drafts; onDrafts: (change: (drafts: Drafts) => Drafts) => void }) {
  const item = props.item;
  const draft = () => props.drafts().get(item.id);
  const mode = computed(() => (item.sent && draft() ? "sent" : isDecided(draft()) ? "staged" : "open"));
  const write = (next: LeadQuestionDraft) => props.onDrafts((drafts) => new Map(drafts).set(item.id, next));
  const ids = idsOf(item);
  const pick = probe(`pick:${item.scope}`);
  const change = probe(`change:${item.scope}`);
  const answerWithNote = probe(`note-only:${item.scope}`);
  const openNote = probe(`open-note:${item.scope}`);

  return (
    <>
      {mode() === "sent" ? (
        <AnsweredQuestionCard item={item} draft={draft() ?? { note: "" }} disabled ids={ids} />
      ) : mode() === "staged" ? (
        <AnsweredQuestionCard
          item={item}
          draft={draft() ?? { note: "" }}
          disabled={item.disabled}
          ids={ids}
          onChange={() => {
            change();
            const note = props.drafts().get(item.id)?.note ?? "";
            write({ note, noteOpen: note !== "" });
          }}
        />
      ) : (
        <LeadQuestionCard
          item={item}
          origin={item.origin}
          age={ageText(item.age)}
          draft={draft()}
          disabled={item.disabled}
          ids={ids}
          renderProse={(prose) => <FixtureProse prose={prose} item={item} />}
          renderNoteField={(field) => <FixtureNoteField field={field} item={item} />}
          onPick={(option) => {
            pick();
            write({ note: props.drafts().get(item.id)?.note ?? "", pick: option });
          }}
          onNote={(note) => write({ ...props.drafts().get(item.id), note })}
          onOpenNote={() => {
            openNote();
            const current = props.drafts().get(item.id);
            write({ ...current, note: current?.note ?? "", noteOpen: true });
          }}
          onAnswerWithNote={() => {
            const note = props.drafts().get(item.id)?.note ?? "";
            if (!note.trim()) return;
            answerWithNote();
            write({ note, noteOnly: true });
          }}
        />
      )}
    </>
  );
}

function QuestionList(props: { id: string; list: LeadQuestionCardItem["list"]; drafts: () => Drafts; onDrafts: (change: (drafts: Drafts) => Drafts) => void }) {
  return (
    <View testID={props.id} class={`${DROPDOWN_MENU_POPUP_CLASS} flex-col`} style={{ width: fixture.listWidth }}>
      <View class="min-h-0 flex-col gap-2 px-4 py-3">
        {items.filter((item) => item.list === props.list).map((item) => (
          <QuestionSlot item={item} drafts={props.drafts} onDrafts={props.onDrafts} />
        ))}
      </View>
    </View>
  );
}

export function LeadQuestionCardFixture() {
  const drafts = signal<Drafts>(initialDrafts());
  const onDrafts = (change: (current: Drafts) => Drafts) => drafts.set(change(drafts()));
  return (
    <View
      testID="fixture"
      class="self-start flex-row items-start bg-background text-foreground antialiased"
      style={{ gap: fixture.gap, padding: fixture.padding }}
    >
      <QuestionList id={fixture.firstListId} list="first" drafts={drafts} onDrafts={onDrafts} />
      <QuestionList id={fixture.secondListId} list="second" drafts={drafts} onDrafts={onDrafts} />
    </View>
  );
}
