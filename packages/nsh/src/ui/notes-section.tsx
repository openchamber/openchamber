import { cleanup, computed, effect, Scroll, signal, Text, untracked, View } from "nsh";

import type { scheduleKnowledgeDelete } from "@/components/session/project-context/pendingKnowledgeDeletes";
import type { ProjectNote, ProjectRef } from "@/lib/projectContextApi";
import { createProjectIdFromPath } from "@/lib/projectId";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";

import { phoneSurface } from "../host/phone-surface";
import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleDateString, dateToLocaleTimeString } from "../lib/i18n/intl";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { Icon } from "./icon";
import { KnowledgeMenu, KnowledgePinToggle } from "./knowledge-actions";
import { KnowledgeCard } from "./knowledge-card";
import { KnowledgeComposer } from "./knowledge-composer";
import { KnowledgeEntryView } from "./knowledge-entry-view";
import { KnowledgeSplit } from "./knowledge-split";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { lazyScreen } from "../app/lazy-screen";
import { normalizeNoteValue } from "./note-editor.marks";
import { createNoteSyntaxParser } from "./note-editor.syntax";
import { INSTANT_TOOLTIP, rowTooltip } from "./row-tooltip";
import { toast } from "./toast";
import { TooltipView } from "./tooltip-hold";

const NoteEditor = lazyScreen(() => import("./note-editor").then((module) => module.NoteEditor));

export type NotesSectionProps = {
  projectRef: ProjectRef;
  notes: ProjectNote[];
  disabled: boolean;
  query: string;
  pinnedNoteIds: ReadonlySet<string>;
  onTogglePinned: (noteId: string, pinned: boolean) => Promise<boolean>;
  openNoteId: string | null;
  onOpenNote: (noteId: string | null) => void;
  split: boolean;
  createNote?: (project: ProjectRef, value: { body: string }) => Promise<ProjectNote | null>;
  saveNoteBody?: (project: ProjectRef, noteId: string, body: string) => Promise<boolean>;
  deleteNote?: (project: ProjectRef, noteId: string) => Promise<boolean>;
  getProjectError?: (project: ProjectRef) => string | null;
  pendingDeletes?: ReadonlySet<string>;
  scheduleDelete?: typeof scheduleKnowledgeDelete;
  openSessionLink?: (sessionId: string, messageId: string | null) => void | Promise<void>;
  splitTitle?: (body: string) => { title: string; rest: string };
  maxLength?: number;
  testID?: string;
};

type OpenSession = NotesSectionProps["openSessionLink"];
type SplitTitle = NotesSectionProps["splitTitle"];
const SAVE_DELAY = 400;
const MAX_BODY_LENGTH = 3000;
const sub = (testID: string | undefined, part: string) => testID ? `${testID}-${part}` : undefined;

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const year = date.getFullYear();
  const locale = currentIntlLocale();
  if (year === now.getFullYear()) {
    if (date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
      return dateToLocaleTimeString(date, locale, { hour: "numeric", minute: "2-digit" });
    }
    return dateToLocaleDateString(date, locale, { month: "short", day: "numeric" });
  }
  return dateToLocaleDateString(date, locale, { year: "numeric", month: "short", day: "numeric" });
}

function NoteMeta(props: { note: ProjectNote; pinned: boolean; openSession?: OpenSession; testID?: string }) {
  const label = () => props.note.source === "selection" ? t("rightSidebar.contextNotesTodo.notes.source.selection")
    : props.note.source === "agent" ? t("rightSidebar.contextNotesTodo.notes.source.agent") : null;
  const openLabel = () => t("rightSidebar.contextNotesTodo.notes.source.open");
  return () => {
    const source = label();
    const origin = props.note.origin;
    return (
      <View class={`min-w-0 flex-row flex-wrap items-center gap-x-1.5 text-muted-foreground ${phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]"}`}>
        {source && origin && props.openSession ? (
          <TooltipView
            closeOnLift
            role="button"
            focusable
            testID={sub(props.testID, "source")}
            accessibilityLabel={openLabel()}
            tooltip={rowTooltip(openLabel(), INSTANT_TOOLTIP)}
            class={`justify-center text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${phoneSurface() ? "min-h-9 min-w-9" : ""}`}
            onPress={() => { void props.openSession?.(origin.sessionId, origin.messageId ?? null); }}
          >
            <Text class="underline decoration-dotted underline-offset-2">{source}</Text>
          </TooltipView>
        ) : source ? <Text>{source}</Text> : null}
        {source ? <Text accessibilityElementsHidden>·</Text> : null}
        <Text>{formatDate(props.note.updatedAt || props.note.createdAt)}</Text>
        {props.pinned ? (
          <>
            <Text accessibilityElementsHidden>·</Text>
            <View class="flex-row items-center gap-0.5">
              <Icon name="pushpin-2-fill" class="size-3" />
              <Text>{t("rightSidebar.contextNotesTodo.pin.attached")}</Text>
            </View>
          </>
        ) : null}
      </View>
    );
  };
}

type NoteActions = {
  note: ProjectNote;
  pinned: boolean;
  onTogglePinned: () => void;
  onDelete: () => void;
  openSession?: OpenSession;
  testID?: string;
};

function deleteItems(remove: () => void) {
  return [{ id: "delete", label: t("rightSidebar.contextNotesTodo.notes.actions.delete"), destructive: true, onSelect: remove }];
}

function NoteCard(props: NoteActions & { splitTitle?: SplitTitle; selected: boolean; onOpen: () => void }) {
  const content = computed(() => props.splitTitle?.(props.note.body) ?? { title: props.note.body, rest: "" });
  const items = () => deleteItems(props.onDelete);
  return (
    <KnowledgeCard
      testID={props.testID}
      selected={props.selected}
      entryId={props.note.id}
      onOpen={props.onOpen}
      label={content().title || t("rightSidebar.contextNotesTodo.notes.actions.expand")}
      header={<Text class={`min-w-0 flex-1 truncate font-medium text-foreground ${phoneSurface() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]"}`}>{content().title}</Text>}
      actions={(
        <>
          <KnowledgePinToggle testID={sub(props.testID, "pin")} phone={phoneSurface()} pinned={props.pinned} onToggle={props.onTogglePinned} />
          <KnowledgeMenu testID={sub(props.testID, "menu")} phone={phoneSurface()} items={items()} />
        </>
      )}
      menuItems={items()}
      footer={<NoteMeta note={props.note} pinned={props.pinned} openSession={props.openSession} testID={props.testID} />}
    >
      {content().rest ? (
        phoneSurface() ? (
          <Scroll
            class="w-full min-w-0 max-h-[6.46875rem] text-muted-foreground text-[16px] leading-[23px]"
            style={{ maskImage: content().rest.length > 180 || content().rest.split("\n").length > 4 ? "linear-gradient(to bottom, black 55%, transparent)" : undefined }}
          >
            <SimpleMarkdownRenderer content={content().rest} className="text-[16px] leading-[26px]" enableFileReferences={false} />
          </Scroll>
        ) : (
          <View
            class="overflow-hidden max-h-[5.0625rem] text-muted-foreground text-[12.5px] leading-[18px]"
            style={{ maskImage: content().rest.length > 180 || content().rest.split("\n").length > 4 ? "linear-gradient(to bottom, black 55%, transparent)" : undefined }}
          >
            <SimpleMarkdownRenderer content={content().rest} className="text-[12.5px] leading-[18px]" enableFileReferences={false} />
          </View>
        )
      ) : null}
    </KnowledgeCard>
  );
}

function NoteView(props: NoteActions & { saveBody: (body: string) => Promise<boolean>; onClose: () => void; showBack: boolean; maxLength: number }) {
  let sent = untracked(() => props.note.body);
  let stored = sent;
  let attempt = 0;
  let storedAttempt = 0;
  let activeSaves = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const draft = signal(sent);
  const parseSyntax = createNoteSyntaxParser();
  const syntax = computed(() => parseSyntax(normalizeNoteValue(draft())));

  effect(() => {
    const body = props.note.body;
    untracked(() => {
      if (activeSaves || body === sent.trim() || draft() !== sent) return;
      sent = body;
      stored = body;
      draft.set(body);
    });
  });

  const flush = () => {
    clearTimeout(timer);
    const body = draft();
    if (body === sent) return;
    if (!body.trim()) {
      draft.set(sent);
      return;
    }
    sent = body;
    activeSaves += 1;
    const request = ++attempt;
    void props.saveBody(body).then((saved) => {
      activeSaves -= 1;
      if (saved && request > storedAttempt) {
        storedAttempt = request;
        stored = body;
      } else if (!saved && request === attempt) {
        sent = stored;
      }
    });
  };
  const change = (body: string) => {
    draft.set(body);
    clearTimeout(timer);
    if (body !== sent && body.trim()) timer = setTimeout(flush, SAVE_DELAY);
  };
  cleanup(flush);

  return (
    <KnowledgeEntryView
      testID={props.testID}
      showBack={props.showBack}
      backLabel={t("rightSidebar.contextNotesTodo.notes.actions.back")}
      onClose={props.onClose}
      meta={<NoteMeta note={props.note} pinned={props.pinned} openSession={props.openSession} testID={props.testID} />}
      actions={(
        <>
          <KnowledgePinToggle testID={sub(props.testID, "pin")} alwaysVisible pinned={props.pinned} onToggle={props.onTogglePinned} />
          <KnowledgeMenu testID={sub(props.testID, "menu")} alwaysVisible items={deleteItems(props.onDelete)} />
        </>
      )}
    >
      <NoteEditor
        testID={sub(props.testID, "body")}
        value={draft()}
        markdownSyntax={syntax()}
        onChange={change}
        onBlur={flush}
        ariaLabel={t("rightSidebar.contextNotesTodo.notes.editorLabel")}
        maxLength={props.maxLength}
      />
    </KnowledgeEntryView>
  );
}

export function NotesSection(props: NotesSectionProps) {
  const runtimeIsCurrent = untracked(captureRuntimeInstance);
  const owner = () => createProjectIdFromPath(props.projectRef.path);
  const key = (noteId: string) => `note:${owner()}:${noteId}`;
  const pinned = (noteId: string) => props.pinnedNoteIds.has(noteId);
  const maxLength = () => props.maxLength ?? MAX_BODY_LENGTH;
  const visible = computed(() => props.notes.filter((note) => !props.pendingDeletes?.has(key(note.id)) && matchesRankQuery([note.body], props.query)));
  const opened = computed(() => props.notes.find((note) => note.id === props.openNoteId));
  const isOpen = computed(() => opened() !== undefined);
  const hasNotes = computed(() => visible().length > 0);
  const detail = computed(() => {
    const note = opened();
    return note ? [{ key: key(note.id), note, project: props.projectRef }] : [];
  });
  const close = () => props.onOpenNote(null);
  effect(() => { if (props.openNoteId && !opened()) untracked(close); });

  const report = (message: string, project: ProjectRef) => {
    const description = props.getProjectError?.(project);
    toast.error(message, description ? { description } : undefined);
  };
  const add = async (body: string) => {
    const project = props.projectRef;
    if (await props.createNote?.(project, { body })) return true;
    report(t("rightSidebar.contextNotesTodo.toast.createNoteFailed"), project);
    return false;
  };
  const save = async (project: ProjectRef, id: string, body: string) => {
    const saved = runtimeIsCurrent() && (await props.saveNoteBody?.(project, id, body).catch(() => false) ?? false);
    if (!saved) report(t("rightSidebar.contextNotesTodo.toast.saveNotesFailed"), project);
    return saved;
  };
  const toggle = async (id: string) => {
    const project = props.projectRef;
    if (!await props.onTogglePinned(id, !pinned(id))) report(t("rightSidebar.contextNotesTodo.toast.saveNotesFailed"), project);
  };
  const remove = (id: string) => {
    const project = props.projectRef;
    const deletionKey = key(id);
    const deleteNote = props.deleteNote;
    if (props.openNoteId === id) close();
    props.scheduleDelete?.({
      key: deletionKey,
      message: t("rightSidebar.contextNotesTodo.deleted.note"),
      undoLabel: t("rightSidebar.contextNotesTodo.undo"),
      run: () => deleteNote?.(project, id) ?? Promise.resolve(false),
      onFailure: () => report(t("rightSidebar.contextNotesTodo.toast.deleteNoteFailed"), project),
    });
  };

  const list = () => (
    <View testID={sub(props.testID, "list")} class="gap-2">
      <KnowledgeComposer
        testID={sub(props.testID, "composer")}
        multiline
        placeholder={t("rightSidebar.contextNotesTodo.notes.placeholder")}
        addLabel={t("rightSidebar.contextNotesTodo.notes.addAria")}
        maxLength={maxLength()}
        projectPath={props.projectRef.path}
        draftKind="note"
        disabled={props.disabled}
        onSubmit={add}
      />
      {!hasNotes() ? (
        props.query.trim() ? <Text class="px-1 text-[12.5px] leading-[18px] text-muted-foreground">{t("rightSidebar.contextNotesTodo.search.noResults", { query: props.query.trim() })}</Text> : null
      ) : (
        <View class="gap-1.5">
          <Each of={visible()} key={(note) => note.id}>
            {(note) => (
              <NoteCard
                testID={sub(props.testID, note().id)}
                note={note()}
                pinned={pinned(note().id)}
                selected={props.split && props.openNoteId === note().id}
                splitTitle={props.splitTitle}
                openSession={props.openSessionLink}
                onOpen={() => props.onOpenNote(note().id)}
                onTogglePinned={() => void toggle(note().id)}
                onDelete={() => remove(note().id)}
              />
            )}
          </Each>
        </View>
      )}
    </View>
  );
  const openView = () => isOpen() ? (
    <Each of={detail()} key={(entry) => entry.key}>
      {(entry) => {
        const { project, note } = untracked(entry);
        return (
          <NoteView
            testID={sub(props.testID, "detail")}
            note={entry().note}
            pinned={pinned(note.id)}
            openSession={props.openSessionLink}
            onClose={close}
            onTogglePinned={() => void toggle(note.id)}
            onDelete={() => remove(note.id)}
            showBack={!props.split}
            saveBody={(body) => save(project, note.id, body)}
            maxLength={maxLength()}
          />
        );
      }}
    </Each>
  ) : null;

  return (
    <View testID={props.testID} class={props.split || isOpen() ? "h-full min-h-0" : "min-h-0"}>
      {props.split ? <KnowledgeSplit list={list()} detail={openView()} emptyLabel={t("rightSidebar.contextNotesTodo.notes.selectHint")} /> : openView() ?? list()}
    </View>
  );
}
