import { useLayoutEffect, useState } from "react";

import { DraftAttachmentNotes } from "@/components/chat/composer/ui/DraftAttachmentNotes";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  draftAttachmentNotesLocale,
  draftAttachmentNotesScenario,
  draftAttachmentNotesStates,
  emptyDraftAttachmentNotesState,
} from "../../../src/ui/draft-attachment-notes.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, draft } of draftAttachmentNotesStates) {
    const panel = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!panel) continue;
    panel.setAttribute("data-testid", id);
    Array.from(panel.children).forEach((row, index) => {
      const note = draft.attachmentNotes?.[index];
      if (!note) return;
      const rowId = `${id}-${note.id}`;
      const [icon, label, size] = Array.from(row.children);
      row.setAttribute("data-testid", rowId);
      icon?.setAttribute("data-testid", `${rowId}-icon`);
      label?.setAttribute("data-testid", `${rowId}-label`);
      size?.setAttribute("data-testid", `${rowId}-size`);
    });
  }
}

function NotesFixture({ empty }: { empty: boolean }) {
  const states = draftAttachmentNotesStates.filter(({ id }) => (id === emptyDraftAttachmentNotesState.id) === empty);
  const { draft } = states[0];
  const [ready, setReady] = useState(false);
  const params = new URLSearchParams(location.search);
  const scenario = draftAttachmentNotesScenario(params.get("state") ?? params.get("scenario"));

  useLayoutEffect(() => {
    const { newSessionDraft } = useSessionUIStore.getState();
    useSessionUIStore.setState({
      newSessionDraft: { ...newSessionDraft, open: scenario !== "closed", workDraftId: scenario === "no-draft-id" ? undefined : draft.id },
    });
    useSessionDraftsStore.setState({
      runtimeKey: scenario === "no-snapshot" ? null : scenario === "other-runtime" ? "other-runtime" : getRuntimeKey(),
      drafts: scenario === "missing-draft" || scenario === "no-snapshot" ? [] : [draft],
    });
    useI18nStore.setState({ locale: draftAttachmentNotesLocale, dictionary: arabic, loadingLocale: null });
    setReady(true);
  }, [draft, scenario]);

  if (!ready) return null;
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <DraftAttachmentNotes />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

export const DraftAttachmentNotesFixture = () => <NotesFixture empty={false} />;
export const DraftAttachmentNotesEmptyFixture = () => <NotesFixture empty />;
