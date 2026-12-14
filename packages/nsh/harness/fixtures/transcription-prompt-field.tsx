import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { TranscriptionPromptField } from "../../src/ui/transcription-prompt-field";
import { transcriptionPromptFieldStates, type TranscriptionPromptFieldState } from "../../src/ui/transcription-prompt-field.states";
import { probe } from "../probe";

function Fixture({ language }: { language: TranscriptionPromptFieldState["locale"] }) {
  const states = transcriptionPromptFieldStates.filter((state) => state.locale === language);
  const prompt = signal(states[0]?.props.sttPrompt);
  if (locale() !== language) void showLocale(language);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === language
        ? states.map(({ id, width, direction }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <TranscriptionPromptField
                testID={id}
                sttPrompt={prompt()}
                onSttPromptChange={(next) => {
                  prompt.set(next);
                  probe(`change:${id}`)();
                  probe(`value:${id}:${JSON.stringify(next)}`)();
                }}
              />
            </View>
          ))
        : null}
    </View>
  );
}

export function TranscriptionPromptFieldFixture() {
  return <Fixture language="en" />;
}

export function TranscriptionPromptFieldRtlFixture() {
  return <Fixture language="ar" />;
}
