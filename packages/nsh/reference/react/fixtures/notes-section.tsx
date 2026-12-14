import * as React from "react";

import { NotesSection } from "@/components/session/project-context/NotesSection";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useProjectContextStore } from "@/stores/useProjectContextStore";

import { NOTE_TIME, NOTES, NOTES_UNIT, PROJECT, notesState } from "../../../src/ui/notes-section.states";
import { Tagger } from "./tag";

const state = notesState(new URLSearchParams(location.search).get("unit"));

function Fixture() {
  const [notes, setNotes] = React.useState(state.empty ? [] : NOTES);
  const [pinned, setPinned] = React.useState(new Set(NOTES.filter((note) => note.pinned).map((note) => note.id)));
  const [open, setOpen] = React.useState<string | null>(state.open ?? null);
  const { t } = useI18n();
  React.useLayoutEffect(() => {
    const original = useProjectContextStore.getState();
    let count = 0;
    let saves = 0;
    useProjectContextStore.setState({
      getEntry: (project) => ({ ...original.getEntry(project), error: state.failure ? "Project fixture write failed" : null }),
      createNote: async (_project, { body }) => {
        if (state.failure === "add") return null;
        const note = { id: `added-${++count}`, body, source: "manual" as const, pinned: false, updatedAt: NOTE_TIME, createdAt: NOTE_TIME };
        setNotes((prior) => [note, ...prior]);
        return note;
      },
      saveNoteBody: async (_project, id, body) => {
        saves += 1;
        if (state.failure === "save" && saves === 1) return false;
        setNotes((prior) => prior.map((note) => note.id === id ? { ...note, body: body.trim() } : note));
        return true;
      },
      deleteNote: async (_project, id) => {
        if (state.failure === "delete") return false;
        setNotes((prior) => prior.filter((note) => note.id !== id));
        return true;
      },
    });
    return () => useProjectContextStore.setState(original);
  }, []);

  const tagParts = React.useCallback((root: HTMLElement) => {
    const panel = root.querySelector(`[data-testid="${NOTES_UNIT}"]`);
    if (!panel) return;
    const tag = (node: Element | null | undefined, suffix: string) => node?.setAttribute("data-testid", `${NOTES_UNIT}-${suffix}`);
    const byLabel = (within: Element, label: string) => [...within.querySelectorAll("[aria-label]")].find((node) => node.getAttribute("aria-label") === label);
    const pinLabels = [t("rightSidebar.contextNotesTodo.pin.attach"), t("rightSidebar.contextNotesTodo.pin.detach")];
    for (const row of panel.querySelectorAll("[data-knowledge-entry-id]")) {
      const id = row.getAttribute("data-knowledge-entry-id");
      tag(row, id ?? "");
      tag(pinLabels.map((label) => byLabel(row, label)).find(Boolean), `${id}-pin`);
      tag(byLabel(row, t("rightSidebar.contextNotesTodo.actions.more")), `${id}-menu`);
      tag(byLabel(row, t("rightSidebar.contextNotesTodo.notes.source.open")), `${id}-source`);
    }
    tag(panel.querySelector("textarea"), "composer-field");
    tag(byLabel(panel, t("rightSidebar.contextNotesTodo.notes.addAria")), "composer-add");
    tag(byLabel(panel, t("rightSidebar.contextNotesTodo.notes.editorLabel")), "detail-body-editor");
    tag(byLabel(panel, t("rightSidebar.contextNotesTodo.notes.actions.back")), "detail-back");
    const back = byLabel(panel, t("rightSidebar.contextNotesTodo.notes.actions.back"));
    const detail = byLabel(panel, t("rightSidebar.contextNotesTodo.notes.editorLabel"));
    const toolbar = back?.parentElement ?? detail?.closest(".max-w-3xl")?.firstElementChild;
    if (toolbar) {
      tag(byLabel(toolbar, t("rightSidebar.contextNotesTodo.actions.more")), "detail-menu");
      tag(pinLabels.map((label) => byLabel(toolbar, label)).find(Boolean), "detail-pin");
    }
  }, [t]);

  React.useLayoutEffect(() => {
    const observer = new MutationObserver(() => {
      for (const item of document.querySelectorAll('[role="menuitem"]')) {
        if (item.textContent === t("rightSidebar.contextNotesTodo.notes.actions.delete")) item.setAttribute("data-testid", `${NOTES_UNIT}-detail-menu-item-delete`);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [t]);

  return (
    <>
      <Tagger apply={tagParts} />
      <div className="bg-background p-3" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 390, height: 560 }}>
        <div data-testid={NOTES_UNIT} className={state.split || open ? "h-full min-h-0" : "min-h-0"}>
          <NotesSection
            projectRef={PROJECT}
            notes={notes}
            disabled={state.disabled === true}
            query={state.query ?? ""}
            pinnedNoteIds={pinned}
            onTogglePinned={async (id, pin) => {
              if (state.failure === "pin") return false;
              setPinned((prior) => {
                const next = new Set(prior);
                if (pin) next.add(id);
                else next.delete(id);
                return next;
              });
              return true;
            }}
            openNoteId={open}
            onOpenNote={setOpen}
            split={state.split === true}
          />
        </div>
      </div>
      <Toaster />
    </>
  );
}

export function NotesSectionFixture() {
  const [ready, setReady] = React.useState(!state.locale);
  React.useLayoutEffect(() => {
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
  }, []);
  return ready ? <I18nProvider><TooltipProvider><Fixture /></TooltipProvider></I18nProvider> : null;
}
