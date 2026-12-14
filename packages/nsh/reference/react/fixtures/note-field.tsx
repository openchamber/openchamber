import { useState } from "react";

import { NoteField, NoteOnlyButton, NoteToggle, ShortTextarea } from "@/components/chat/uiBlocks/NoteField";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { noteFieldStates } from "../../../src/ui/note-field.states";
import { Tag, Tagger } from "./tag";

function tagFields(root: HTMLElement) {
  for (const cell of root.querySelectorAll<HTMLElement>("[data-note-field]")) {
    const id = cell.dataset.noteField;
    const field = cell.querySelector("textarea");
    field?.parentElement?.parentElement?.setAttribute("data-testid", `${id}`);
    field?.setAttribute("data-testid", `${id}-field`);
    cell.querySelector('[role="separator"]')?.setAttribute("data-testid", `${id}-resize`);
  }
}

function NoteForm({ id, open }: { id: string; open: boolean }) {
  const [shown, setShown] = useState(open);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  if (!shown) {
    return <Tag id={`${id}-toggle`}><NoteToggle onOpen={() => setShown(true)} /></Tag>;
  }
  return (
    <>
      <NoteField value={note} rows={1} disabled={sent} onChange={setNote} onSubmit={() => setSent(true)} />
      <Tag id={`${id}-answer`}><NoteOnlyButton note={note} disabled={sent} onAnswer={() => setSent(true)} /></Tag>
    </>
  );
}

function State({ state }: { state: typeof noteFieldStates[number] }) {
  const { t } = useI18n();
  const [note, setNote] = useState(state.kind === "field" ? state.value : "");
  switch (state.kind) {
    case "form":
      return <NoteForm id={state.id} open={state.open ?? false} />;
    case "field":
      return <NoteField value={note} rows={state.rows} disabled={state.disabled ?? false} onChange={setNote} />;
    case "short":
      return <ShortTextarea defaultValue={state.value} rows={state.rows} maxLength={6}
        aria-label={t("chat.uiBlock.note.on", { question: "Scope" })}
        placeholder={t("chat.uiBlock.note.placeholder")}
      />;
    case "answer":
      return <Tag id={state.id}><NoteOnlyButton note={state.note} disabled={state.disabled} onAnswer={() => undefined} /></Tag>;
  }
}

export function ShortTextareaFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagFields} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {noteFieldStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} data-note-field={state.id}
            style={{ width: state.width, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
            <State state={state} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
