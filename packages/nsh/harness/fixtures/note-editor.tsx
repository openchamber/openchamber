import { computed, host, platform, signal, Storage, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { NoteEditor } from "../../src/ui/note-editor";
import { normalizeNoteValue } from "../../src/ui/note-editor.marks";
import { NOTE_EDITOR_LABEL_KEY, noteEditorColumns } from "../../src/ui/note-editor.states";
import type { NoteEditorState } from "../../src/ui/note-editor.states";
import { probe } from "../probe";
import { createNoteSyntaxParser } from "../../src/ui/note-editor.syntax";

function State(props: { state: NoteEditorState }) {
  const { id, width, height, direction, plain, props: initial } = props.state;
  const value = signal(initial.value);
  const parseSyntax = createNoteSyntaxParser();
  const syntax = computed(() => plain ? undefined : parseSyntax(normalizeNoteValue(value())));
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      <NoteEditor
        testID={id}
        value={value()}
        markdownSyntax={syntax()}
        ariaLabel={t(NOTE_EDITOR_LABEL_KEY)}
        maxLength={initial.maxLength}
        onChange={(next) => {
          probe(`${id}:onChange`)();
          void Storage.setItem(`${id}:value`, next);
          value.set(next);
        }}
        onBlur={probe(`${id}:onBlur`)}
      />
    </View>
  );
}

export function NoteEditorFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {noteEditorColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <State state={state} />)}
        </View>
      ))}
    </View>
  );
}
