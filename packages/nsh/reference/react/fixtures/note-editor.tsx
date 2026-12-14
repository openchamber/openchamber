import { useState } from "react";

import { NoteEditor } from "@/components/session/project-context/NoteEditor";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { NOTE_EDITOR_LABEL_KEY, noteEditorColumns, noteEditorStates } from "../../../src/ui/note-editor.states";
import type { NoteEditorState } from "../../../src/ui/note-editor.states";
import { Tag, Tagger } from "./tag";

function tagEditors(root: HTMLElement) {
  for (const { id } of noteEditorStates) {
    const part = id === "note-editor-overflow" ? ".cm-editor" : ".cm-content";
    root.querySelector(`[data-testid="${id}"] ${part}`)?.setAttribute("data-testid", `${id}-editor`);
  }
}

function State({ state: { id, width, height, direction, props } }: { state: NoteEditorState }) {
  const { t } = useI18n();
  const [value, setValue] = useState(props.value);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
      <Tag id={id}>
        <NoteEditor value={value} onChange={setValue} onBlur={() => undefined} ariaLabel={t(NOTE_EDITOR_LABEL_KEY)} maxLength={props.maxLength} />
      </Tag>
    </div>
  );
}

export function NoteEditorFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {noteEditorColumns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <State key={state.id} state={state} />)}
          </div>
        ))}
        <Tagger apply={tagEditors} />
      </div>
    </I18nProvider>
  );
}
