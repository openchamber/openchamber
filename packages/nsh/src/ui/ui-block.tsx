import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import {
  answeringFrame,
  blockDecisions,
  blockFields,
  blockNode,
  blockPath,
  blockProps,
  decisionTitles,
  NO_EXTENSION_BLOCKS,
  noteSlot,
  parseUiBlock,
} from "@/components/chat/uiBlocks/catalog";
import type { ExtensionBlocks } from "@/components/chat/uiBlocks/catalog";
import {
  answerFieldNotes,
  describeUiBlockAnswer,
  describeUiBlockReplyAnswer,
  pageAnswerNamesButton,
} from "@/components/chat/uiBlocks/answer";
import type { Chosen, FormState, Notes } from "@/components/chat/uiBlocks/blockForm";
import type { UiBlockAnswer, UiBlockAnswerData, UiBlockFieldValue, UiBlockReplyAnswerData } from "@/components/chat/uiBlocks/answer";
import type { ReplyDraftStorage } from "@/hooks/useReplyDraftPersistence";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button as UiButton } from "./button";
import { cx } from "./class-names";
import type { ExtensionBlockFrameProps } from "./extension-block-frame";
import { NoteField, NoteOnlyButton, NoteToggle } from "./note-field";
import { FormContext, TestIDContext } from "./ui-block-form";
import { NotDrawn } from "./ui-block-not-drawn";
import { ExtensionBlocksContext, withoutPageArgs } from "./ui-block-pages";
import type { ExtensionContextValue } from "./ui-block-pages";
import { blockSurface, META, SurfaceContext, surroundingText } from "./ui-block-tones";
import { DirectoryContext } from "./ui-block-context";
import type { Slot, WaitingForm } from "./ui-block-nodes";
import { samePlace, SlotContext, WaitingFormContext, BlockButton, OfflineContext, Node } from "./ui-block-nodes";

export type UiBlockHost =
  | { kind: "page"; submit: ((answer: UiBlockAnswer) => Promise<void>) | null; answered: UiBlockAnswerData | null }
  | { kind: "reply"; submit: ((answer: UiBlockReplyAnswerData, text: string) => Promise<void>) | null; answered: UiBlockReplyAnswerData | null };

const noHost: UiBlockHost = { kind: "reply", submit: null, answered: null };

const chosenFrom = (host: UiBlockHost): Chosen => {
  if (!host.answered) return new Map();
  if (host.kind === "page") return host.answered.button === undefined ? new Map() : new Map([[host.answered.value ?? "", host.answered.button]]);
  return new Map(host.answered.picks.map((pick) => [pick.value ?? "", pick.button ?? null]));
};

const notesFrom = (host: UiBlockHost): Notes =>
  host.kind === "reply" && host.answered ? new Map(host.answered.picks.flatMap((pick) => (pick.note ? [[pick.value ?? "", pick.note]] : []))) : new Map();

const fieldNotesFrom = (host: UiBlockHost): Notes => new Map(Object.entries(host.answered?.notes ?? {}));

export type UiBlockProps = {
  source: string;
  complete: boolean;
  host?: UiBlockHost;
  draft?: ReplyDraftStorage;
  actions?: JSX.Element;
  onNotDrawn?: (errors: string[]) => void;
  offline?: boolean;
  extensionBlocks?: ExtensionBlocks;
  unreadExtensions?: string | null;
  renderBlockPane?: ExtensionBlockFrameProps["renderBlockPane"];
  directory?: string;
  marginClass?: string;
  textClass?: string;
  testID?: string;
};

export function UiBlock(props: UiBlockProps) {
  const host = () => props.host ?? noHost;
  const surface = untracked(() => blockSurface(props.host?.kind));
  const extensionBlocks = () => props.extensionBlocks ?? NO_EXTENSION_BLOCKS;
  const inReply = memo(() => host().kind === "reply");
  const parsed = computed(() => parseUiBlock(props.source, props.complete, inReply(), extensionBlocks()));
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const initialHost = untracked(host);
  const initialDraft = initialHost.answered ? undefined : props.draft?.load();
  const values = signal<Record<string, UiBlockFieldValue>>(initialHost.answered?.values ?? initialDraft?.values ?? {});
  const chosen = signal<Chosen>(initialDraft ? new Map(initialDraft.chosen) : chosenFrom(initialHost));
  const notes = signal<Notes>(initialDraft ? new Map(initialDraft.notes) : notesFrom(initialHost));
  const fieldNotes = signal<Notes>(initialDraft ? new Map(initialDraft.fieldNotes) : fieldNotesFrom(initialHost));
  const pageNote = (answer: UiBlockHost["answered"]) => (answer && "note" in answer ? (answer.note ?? "") : "");
  const note = signal(initialDraft?.note ?? pageNote(initialHost.answered));
  const noteOpen = signal(untracked(note) !== "");
  const noteOpened = signal(false);
  const sending = signal(false);
  const sent = signal(initialHost.answered !== null);
  const failed = signal(false);
  let delivering = false;
  const isEmpty = () => !chosen().size && !notes().size && !fieldNotes().size && !note() && !Object.keys(values()).length;
  const offline = () => props.offline === true;

  let shownAnswer = initialHost.answered;
  effect(() => {
    const current = host();
    if (current.answered === shownAnswer) return;
    shownAnswer = current.answered;
    if (!current.answered) return;
    untracked(() => {
      values.set(current.answered?.values ?? {});
      chosen.set(chosenFrom(current));
      notes.set(notesFrom(current));
      fieldNotes.set(fieldNotesFrom(current));
      note.set(pageNote(current.answered));
      noteOpen.set(pageNote(current.answered) !== "");
      sent.set(true);
    });
  });

  effect(() => {
    const parsedNow = parsed();
    if (parsedNow.kind === "invalid" && !props.unreadExtensions) untracked(() => props.onNotDrawn?.(parsedNow.errors));
  });

  let draftRead = props.draft !== undefined;
  effect(() => {
    const draft = props.draft;
    if (!draft || draftRead) return;
    draftRead = true;
    untracked(() => {
      if (host().answered || !isEmpty()) return;
      const stored = draft.load();
      if (!stored) return;
      values.set(stored.values);
      chosen.set(new Map(stored.chosen));
      notes.set(new Map(stored.notes));
      fieldNotes.set(new Map(stored.fieldNotes));
      note.set(stored.note);
      noteOpen.set(stored.note !== "");
    });
  });

  effect(() => {
    const draft = props.draft;
    const state = { values: values(), chosen: chosen(), notes: notes(), fieldNotes: fieldNotes(), note: note() };
    const answered = host().answered !== null;
    const isSent = sent();
    if (!draft) return;
    untracked(() => {
      if (answered || isEmpty()) draft.save(null);
      else if (!isSent) draft.save({ chosen: [...state.chosen], notes: [...state.notes], fieldNotes: [...state.fieldNotes], note: state.note, values: state.values });
    });
  });

  const deliver = (send: () => Promise<void>) => {
    if (delivering) return Promise.resolve(false);
    const draft = untracked(() => props.draft);
    delivering = true;
    sending.set(true);
    failed.set(false);
    return send()
      .then(
        () => {
          draft?.save(null);
          sent.set(true);
          return true;
        },
        () => {
          delivering = false;
          failed.set(true);
          return false;
        },
      )
      .finally(() => sending.set(false));
  };

  const kind = memo(() => parsed().kind);
  const root = () => {
    const current = parsed();
    return current.kind === "ready" ? current.root : null;
  };
  const pages = computed(() => withoutPageArgs(root(), extensionBlocks()));
  const drawnRoot = memo(() => pages().root, (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const frameName = () => {
    const current = root();
    return current ? answeringFrame(current, extensionBlocks()) : null;
  };
  const trimmedNote = () => note().trim();
  const fields = computed(() => {
    const current = root();
    return current && props.complete ? blockFields(current) : [];
  });
  const decisions = computed(() => {
    const current = root();
    return current ? blockDecisions(current) : [];
  });
  const titles = computed(() => {
    const current = root();
    return current ? decisionTitles(current) : new Set<string>();
  });
  const answerValues = computed(() => ({
    ...Object.fromEntries(fields().flatMap((field) => (field.initial === undefined ? [] : [[field.name, field.initial]]))),
    ...values(),
  }));
  const answerNotes = () => answerFieldNotes(fields(), fieldNotes());
  const disabled = () => !host().submit || !props.complete || sending() || sent();

  const pageData = (button: string | undefined, value: string | undefined): UiBlockAnswerData => {
    const data: UiBlockAnswerData = { values: answerValues() };
    if (button !== undefined) data.button = button;
    if (value) data.value = value;
    const notesNow = answerNotes();
    if (notesNow) data.notes = notesNow;
    if (trimmedNote()) data.note = trimmedNote();
    return data;
  };

  const replyAnswer = (choices: Chosen) => {
    const answer: UiBlockReplyAnswerData = { picks: [], values: answerValues(), skipped: [] };
    const notesNow = answerNotes();
    if (notesNow) answer.notes = notesNow;
    for (const decision of decisions()) {
      const pick: UiBlockReplyAnswerData["picks"][number] = {};
      const button = choices.get(decision);
      const decisionNote = notes().get(decision)?.trim();
      if (button) pick.button = button;
      if (decision) pick.value = decision;
      if (decisionNote) pick.note = decisionNote;
      if (pick.button || pick.note) answer.picks.push(pick);
      else answer.skipped.push(decision);
    }
    const frame = frameName();
    if (frame && trimmedNote()) answer.picks.unshift({ value: frame, note: trimmedNote() });
    return answer;
  };

  const sendReply = (choices: Chosen) => {
    const current = untracked(host);
    if (offline() || current.kind !== "reply" || !current.submit) return;
    const submit = current.submit;
    const answer = untracked(() => replyAnswer(choices));
    const text = untracked(() => describeUiBlockReplyAnswer(fields(), answer));
    void deliver(() => submit(answer, text));
  };

  const answerFromFrame = async (name: string, text: string) => {
    if (offline()) throw new Error(t("connection.unavailable.reconnectToSubmit"));
    const current = untracked(host);
    if (untracked(disabled) || delivering || !current.submit) throw new Error("This block cannot take an answer now.");
    const send = async () => {
      if (current.kind === "reply") {
        const answer = untracked(() => replyAnswer(chosen()));
        const others = answer.picks.filter((pick) => pick.value !== name);
        const noteNow = untracked(trimmedNote);
        const pick: UiBlockReplyAnswerData["picks"][number] = { button: text, value: name };
        if (noteNow) pick.note = noteNow;
        answer.picks = [pick, ...others];
        await current.submit?.(answer, untracked(() => describeUiBlockReplyAnswer(fields(), answer)));
      } else {
        const data = untracked(() => pageData(text, name));
        await current.submit?.({ summary: untracked(() => describeUiBlockAnswer(fields(), data, t("chat.uiBlock.note.label"))), data });
      }
      chosen.set(new Map(untracked(chosen)).set(name, text));
    };
    if (!(await deliver(send))) throw new Error("The answer did not reach the agent.");
  };

  const sendPage = (button: string | undefined, value: string | undefined) => {
    const current = untracked(host);
    if (untracked(disabled) || offline() || current.kind !== "page" || !current.submit) return;
    const submit = current.submit;
    const data = untracked(() => pageData(button, value));
    if (button !== undefined) chosen.set(new Map([[value ?? "", button]]));
    const namesButton = button !== undefined && untracked(() => pageAnswerNamesButton(decisions().length, fields().length));
    const summary = untracked(() => describeUiBlockAnswer(fields(), data, t("chat.uiBlock.note.label"), namesButton));
    void deliver(() => submit({ summary, data }));
  };

  const extensionContext = (): ExtensionContextValue => ({
    blocks: extensionBlocks(),
    args: pages().args,
    renderBlockPane: props.renderBlockPane,
    complete: props.complete,
    answered: (name: string) => chosen().get(name) ?? notes().get(name) ?? (sent() && trimmedNote() ? trimmedNote() : null),
    answer: answerFromFrame,
  });

  const form = computed((): FormState => ({
    values: answerValues(),
    disabled: disabled(),
    chosen: chosen(),
    folds: host().kind === "reply",
    titles: titles(),
    notes: notes(),
    fieldNotes: fieldNotes(),
    setFieldNote: (name, text) => fieldNotes.set(new Map(untracked(fieldNotes)).set(name, text)),
    setValue: (name, value) => values.set({ ...untracked(values), [name]: value }),
    setNote: (decision, text) => notes.set(new Map(untracked(notes)).set(decision, text)),
    answerWithNote: (decision) => {
      if (untracked(disabled)) return;
      const next = new Map(untracked(chosen)).set(decision, null);
      chosen.set(next);
      if (untracked(decisions).every((item) => next.has(item))) sendReply(next);
    },
    reopen: (decision) => {
      if (untracked(disabled)) return;
      const next = new Map(untracked(chosen));
      next.delete(decision);
      chosen.set(next);
    },
    press: (button, value) => {
      if (untracked(disabled)) return;
      const decision = value ?? "";
      if (untracked(host).kind === "page") {
        sendPage(button, value);
        return;
      }
      const next = new Map(untracked(chosen));
      if (next.get(decision) === button) next.delete(decision);
      else next.set(decision, button);
      chosen.set(next);
      if (untracked(decisions).every((item) => next.has(item))) sendReply(next);
    },
  }));

  const frame = memo(frameName);
  const submits = memo(() => Boolean(host().submit || sent()));
  const isPage = memo(() => host().kind === "page");
  const decisionCount = memo(() => decisions().length);
  const savedFrameNote = () => {
    const name = frame();
    return name ? (notes().get(name) ?? "") : "";
  };
  const shownNote = () => note() || savedFrameNote();
  const noteShows = memo(() => {
    if (!(isPage() || frame() !== null) || !(host().submit || shownNote())) return null;
    return noteOpen() || savedFrameNote() ? "field" : disabled() ? null : "toggle";
  });
  const sendLabel = memo(() => {
    const name = frame();
    const offered = isPage() && props.complete && decisionCount() === 0 && (!name || (trimmedNote() !== "" && !chosen().has(name))) && submits();
    if (!offered) return null;
    const current = host();
    return (current.kind === "page" ? current.answered?.button : undefined) ?? t("chat.uiBlock.send");
  });
  const sendButton = () => {
    const label = sendLabel();
    return label === null ? null : <BlockButton props={{ label, variant: "primary" }} />;
  };
  const submitNote = () => {
    const label = untracked(sendLabel);
    if (label !== null && !offline()) untracked(form).press(label, undefined);
  };
  const noteElement = () => {
    const shows = noteShows();
    if (shows === "field") {
      return <NoteField value={shownNote()} disabled={disabled()} onChange={(value: string) => note.set(value)} onSubmit={submitNote} rows={2} autoFocus={untracked(() => noteOpened() && !sent())} />;
    }
    if (shows !== "toggle") return null;
    return (
      <NoteToggle
        onOpen={() => {
          noteOpened.set(true);
          noteOpen.set(true);
        }}
      />
    );
  };
  const answersByNote = memo(() => isPage() && decisionCount() > 0 && !frame() && noteOpen() && !disabled());
  const noteOnly = () => (answersByNote() ? <NoteOnlyButton note={note()} disabled={offline()} onAnswer={() => sendPage(undefined, undefined)} /> : null);
  const place = memo(() => {
    const current = root();
    return current ? noteSlot(current) : null;
  }, samePlace);
  const slot = memo<Slot | null>(() => {
    const at = place();
    return at && noteShows() !== null ? { ...at, element: noteElement, hasTrailing: answersByNote, trailing: noteOnly } : null;
  });

  const lastTabs = memo(() => {
    const children = blockProps.Stack.safeParse(blockNode.safeParse(root()).data?.props).data?.children ?? [];
    return blockNode.safeParse(children.at(-1)).data?.typeName === "Tabs" ? blockPath("", children.length - 1) : null;
  });
  const sendInTabs = memo(() => sendLabel() !== null && !frame() && lastTabs() !== null);
  const waitingForm: WaitingForm = {
    waits: () => isPage() && submits(),
    endPath: () => (isPage() && submits() && sendInTabs() ? lastTabs() : null),
    end: () => (
      <View class="gap-2">
        {noteElement}
        {sendButton}
      </View>
    ),
  };

  const replyForm = memo(() => !isPage() && props.complete && decisionCount() === 0 && fields().length > 0 && submits());
  const hasValue = () => answerNotes() !== undefined || Object.values(answerValues()).some((value) => (Array.isArray(value) ? value.length > 0 : value.trim() !== ""));
  const sendChosen = () => sendReply(untracked(chosen));
  const noteBelow = memo(() => noteShows() !== null && !slot() && !sendInTabs());
  const sendBelow = memo(() => sendLabel() !== null && !sendInTabs());
  const replySend = memo(() => (isPage() || sent() ? null : replyForm() ? "form" : frame() && trimmedNote() ? "note" : null));
  const statusShows = memo(() => replyForm() || ((decisionCount() > 0 || frame() !== null) && !isPage() && submits()));
  const statusText = () => {
    if (failed() && (!replyForm() || hasValue() || frame())) return <Text class="text-status-error">{t("chat.uiBlock.sendFailed")}</Text>;
    if (sent()) return <Text>{t("chat.uiBlock.sent")}</Text>;
    if (chosen().size > 0 && decisionCount() > 1) return <Text>{t("chat.uiBlock.chosenCount", { count: chosen().size, total: decisionCount() })}</Text>;
    return null;
  };
  const problems = () => {
    const current = parsed();
    return current.kind === "ready" ? { dropped: current.dropped, unused: current.unused } : { dropped: [], unused: [] };
  };

  return () => {
    if (kind() === "invalid") {
      const current = parsed();
      return current.kind === "invalid" ? <NotDrawn testID={props.testID} source={props.source} errors={current.errors} unread={props.unreadExtensions} /> : null;
    }
    if (kind() === "empty") return null;
    return (
      <View testID={props.testID} class={cx(props.textClass ?? surroundingText[surface], props.marginClass ?? "my-3")}>
        {() => (offline() && !disabled() ? <Text class={cx("text-muted-foreground", META)}>{t("connection.unavailable.reconnectToSubmit")}</Text> : null)}
        <TestIDContext.Provider value={props.testID}>
        <DirectoryContext.Provider value={props.directory ?? ""}>
          <SurfaceContext.Provider value={surface}>
            <OfflineContext.Provider value={offline}>
              <FormContext.Provider value={form}>
                <SlotContext.Provider value={slot}>
                  <ExtensionBlocksContext.Provider value={extensionContext}>
                    <WaitingFormContext.Provider value={waitingForm}>
                      <Node value={drawnRoot()} />
                    </WaitingFormContext.Provider>
                  </ExtensionBlocksContext.Provider>
                </SlotContext.Provider>
                <If when={noteBelow()}>
                  <View class="mt-2 gap-2">
                    {noteElement}
                    <If when={answersByNote()}><View>{noteOnly}</View></If>
                  </View>
                </If>
                <If when={sendBelow() || Boolean(props.actions)}>
                  <View class="mt-2 flex-row flex-wrap items-center gap-2">
                    {() => (sendBelow() ? sendButton() : null)}
                    <If when={Boolean(props.actions)}>
                      <View class={cx("flex-row items-center", (disabled() || offline()) && "opacity-50")}>{props.actions}</View>
                    </If>
                  </View>
                </If>
              </FormContext.Provider>
              <If when={replySend() !== null}>
                <View class="mt-2">
                  <UiButton
                    testID={part("send")}
                    class="w-fit"
                    label={t("chat.uiBlock.send")}
                    disabled={disabled() || offline() || (replySend() === "form" && !hasValue() && !(frame() && trimmedNote()))}
                    onPress={sendChosen}
                  />
                </View>
              </If>
              <If when={statusShows()}>
                <View testID={part("status")} accessibilityLiveRegion="polite" class={cx("mt-1 min-h-6 flex-row items-center gap-2 text-muted-foreground", META)}>
                  {statusText}
                  <If when={!isPage() && !sent() && chosen().size > 0}>
                    <UiButton
                      variant="ghost"
                      size="xs"
                      class="text-foreground/80 hover:bg-transparent hover:text-foreground"
                      label={t("chat.uiBlock.sendChosen")}
                      disabled={disabled() || offline()}
                      onPress={sendChosen}
                    />
                  </If>
                </View>
              </If>
              <If when={problems().dropped.length > 0}>
                <View class="mt-2">
                  <NotDrawn source={props.source} errors={problems().dropped} unread={props.unreadExtensions} partial />
                </View>
              </If>
              <If when={problems().unused.length > 0}>
                <Text class={cx("mt-2 text-muted-foreground", META)}>{t("chat.uiBlock.unusedNames", { names: problems().unused.join(", ") })}</Text>
              </If>
            </OfflineContext.Provider>
          </SurfaceContext.Provider>
        </DirectoryContext.Provider>
        </TestIDContext.Provider>
      </View>
    );
  };
}
