import { signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { NoteField, NoteOnlyButton, NoteToggle, ShortTextarea } from "../../src/ui/note-field";
import { noteFieldStates } from "../../src/ui/note-field.states";
import { probe } from "../probe";

function NoteForm({ id, open }: { id: string; open: boolean }) {
  const shown = signal(open);
  const note = signal("");
  const sent = signal(false);
  const send = (how: "submit" | "answer") => {
    probe(`${id}:${how}:${note()}`)();
    sent.set(true);
  };
  return (
    <If when={shown()} else={
      <NoteToggle testID={`${id}-toggle`} onOpen={() => {
        probe(`${id}:open`)();
        shown.set(true);
      }} />
    }>
      <NoteField
        testID={id}
        value={note()}
        rows={1}
        disabled={sent()}
        onChange={(value) => {
          note.set(value);
          probe(`${id}:change:${value}`)();
        }}
        onSubmit={() => send("submit")}
      />
      <NoteOnlyButton testID={`${id}-answer`} note={note()} disabled={sent()} onAnswer={() => send("answer")} />
    </If>
  );
}

export function ShortTextareaFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {noteFieldStates.map((state) => {
        const { id, width, direction } = state;
        const note = signal(state.kind === "field" || state.kind === "short" ? state.value : "");
        return (
          <View testID={`${id}-frame`} class="items-start gap-2" style={{ width, direction }}>
            {state.kind === "form" ? <NoteForm id={id} open={state.open ?? false} /> : null}
            {state.kind === "field" ? (
              <NoteField testID={id} value={note()} rows={state.rows} disabled={state.disabled ?? false} onChange={(value) => {
                note.set(value);
                probe(`${id}:change:${value}`)();
              }} />
            ) : null}
            {state.kind === "short" ? (
              <ShortTextarea testID={id} defaultValue={state.value} rows={state.rows} maxLength={6}
                aria-label={t("chat.uiBlock.note.on", { question: "Scope" })}
                placeholder={t("chat.uiBlock.note.placeholder")}
                onChange={({ target }) => probe(`${id}:change:${target.value}`)()}
              />
            ) : null}
            {state.kind === "answer" ? (
              <NoteOnlyButton testID={id} note={state.note} disabled={state.disabled} onAnswer={probe(`${id}:answer`)} />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
