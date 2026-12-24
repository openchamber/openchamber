import { host, signal, View } from "nsh";

import type { buildFormAnswer } from "@/components/chat/formCardState";

import { showLocale } from "../../src/lib/i18n";
import { TranscriptForms } from "../../src/ui/transcript-forms";
import { transcriptFormsDirectory, transcriptFormsStates, type TranscriptFormsState } from "../../src/ui/transcript-forms.states";
import { probe } from "../probe";

function Frame({ state }: { state: TranscriptFormsState }) {
  const recovered = signal(state.recovered);
  return (
    <View testID={state.id} class="px-4" style={{ width: state.width, direction: state.direction }}>
      <TranscriptForms
        testID={state.id}
        sessionId={state.sessionId}
        directory={transcriptFormsDirectory}
        forms={state.forms}
        recovered={recovered()}
        onWaitingBlock={(id) => probe(`${state.id}:waiting:${id}`)()}
        card={() => ({
          replyToForm: async (session: string, form: string, answer: ReturnType<typeof buildFormAnswer>) => {
            probe(`${state.id}:reply:${session}/${form}:${JSON.stringify(answer)}`)();
          },
          cancelRecoveredForm: (session: string, form: string) => {
            probe(`${state.id}:dismiss:${session}/${form}`)();
            recovered.set(recovered().filter((question) => question.sessionID !== session || question.form.id !== form));
          },
        })}
      />
    </View>
  );
}

export function TranscriptFormsFixture() {
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? transcriptFormsStates.map((state) => <Frame state={state} />) : null}
    </View>
  );
}
