import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { NotesSection, type NotesSectionProps } from "../../src/ui/notes-section";
import { NOTE_BODY, NOTE_REST, NOTE_TIME, NOTES, NOTES_UNIT, PROJECT, notesState } from "../../src/ui/notes-section.states";
import { Toaster } from "../../src/ui/sonner";
import { toast } from "../../src/ui/toast";
import { probe } from "../probe";

export function NotesSectionFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = notesState(String(host.params.unit ?? ""));
  const notes = signal(state.empty ? [] : NOTES);
  const pinned = signal(new Set(NOTES.filter((note) => note.pinned).map((note) => note.id)));
  const open = signal<string | null>(state.open ?? null);
  const pending = signal(new Set<string>());
  const mounted = signal(!state.locale);
  let saves = 0;
  let added = 0;
  if (state.locale) void showLocale(state.locale).then(() => mounted.set(true));

  const scheduleDelete: NonNullable<NotesSectionProps["scheduleDelete"]> = ({ key, message, undoLabel, run, onFailure }) => {
    if (pending().has(key)) return;
    pending.set(new Set([...pending(), key]));
    const clear = () => pending.set(new Set([...pending()].filter((candidate) => candidate !== key)));
    const timer = setTimeout(() => {
      toast.dismiss(toastID);
      void run().then((ok) => {
        clear();
        if (!ok) onFailure();
      });
    }, 5000);
    const toastID = toast.message(message, { duration: 5000, action: { label: undoLabel, onClick: () => { clearTimeout(timer); clear(); } } });
  };
  const getError = () => state.failure ? "Project fixture write failed" : null;

  return () => mounted() ? (
    <View testID="fixture" class="bg-background p-3" style={{ width: state.width ?? 390, height: 560, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      <NotesSection
        testID={NOTES_UNIT}
        projectRef={PROJECT}
        notes={notes()}
        disabled={state.disabled === true}
        query={state.query ?? ""}
        pinnedNoteIds={pinned()}
        onTogglePinned={(id, pin) => {
          probe(`pin:${id}:${pin}`)();
          if (state.failure === "pin") return Promise.resolve(false);
          const next = new Set(pinned());
          if (pin) next.add(id);
          else next.delete(id);
          pinned.set(next);
          return Promise.resolve(true);
        }}
        openNoteId={open()}
        onOpenNote={(id) => { probe(`open:${id}`)(); open.set(id); }}
        split={state.split === true}
        splitTitle={(body) => body === NOTE_BODY ? { title: "Release notes", rest: NOTE_REST } : { title: body.trim(), rest: "" }}
        openSessionLink={(session, message) => probe(`source:${session}:${message}`)()}
        createNote={(project, { body }) => {
          probe(`create:${project.id}:${body}`)();
          if (state.failure === "add") return Promise.resolve(null);
          const note = { id: `added-${++added}`, body, source: "manual" as const, pinned: false, createdAt: NOTE_TIME, updatedAt: NOTE_TIME };
          notes.set([note, ...notes()]);
          return Promise.resolve(note);
        }}
        saveNoteBody={(project, id, body) => {
          probe(`save:${project.id}:${id}:${body}`)();
          saves += 1;
          if (state.failure === "save" && saves === 1) return Promise.resolve(false);
          notes.set(notes().map((note) => note.id === id ? { ...note, body: body.trim() } : note));
          return Promise.resolve(true);
        }}
        deleteNote={(project, id) => {
          probe(`delete:${project.id}:${id}`)();
          if (state.failure === "delete") return Promise.resolve(false);
          notes.set(notes().filter((note) => note.id !== id));
          return Promise.resolve(true);
        }}
        getProjectError={getError}
        pendingDeletes={pending()}
        scheduleDelete={scheduleDelete}
      />
      <Toaster />
    </View>
  ) : null;
}
