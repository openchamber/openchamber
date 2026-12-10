import { host, signal, Storage, Text, View } from "nsh";
import { TextProbe } from "openchamber-native";
import type { ImeStep } from "openchamber-native";

import { Composer } from "../../src/ui/composer/Composer";
import type { ComposerApi, ComposerMessage } from "../../src/ui/composer/Composer";
import { fixtureCommands, fixtureFiles, transcriptLines } from "../../src/ui/composer/composer.states";

export const SENT_KEY = "__sent__";
export const PROBE_KEY = "__text_probe__";
export const COMPOSITION_KEY = "__composition__";

type Arrival = { at: number; length: number };

export function ComposerFixture() {
  const sent: ComposerMessage[] = [];
  const dictating = signal(false);
  const compositions: (string | null)[] = [];
  let arrivals: Arrival[] = [];
  let dictationInsert: ((text: string) => void) | undefined;
  let api: ComposerApi | undefined;

  host.on<string>("composer.fill", (text) => api?.setText(text));
  host.on<string>("dictation.hear", (text) => dictationInsert?.(text));
  host.on("composer.focus", () => api?.focus());
  host.on<{ id: number; steps: ImeStep[] }>("ime.compose", ({ id, steps }) => {
    void (async () => {
      try {
        const text = await TextProbe.compose(steps);
        void Storage.setItem(PROBE_KEY, JSON.stringify({ id, text }));
      } catch (error) {
        void Storage.setItem(PROBE_KEY, JSON.stringify({ id, error: String(error) }));
      }
    })();
  });
  host.on<{ id: number; text: string; gap: number }>("probe.type", ({ id, text, gap }) => {
    arrivals = [];
    void (async () => {
      try {
        const keys = await TextProbe.typeTimed(text, gap);
        void Storage.setItem(
          PROBE_KEY,
          JSON.stringify({
            id,
            keys: keys.map((key) => ({
              ...key,
              js: (arrivals.find((a) => a.length === key.length)?.at ?? Number.NaN) - key.sent,
            })),
          }),
        );
      } catch (error) {
        void Storage.setItem(PROBE_KEY, JSON.stringify({ id, error: String(error) }));
      }
    })();
  });

  const record = (message: ComposerMessage) => {
    sent.push(message);
    const summary = sent.map((m) => ({
      text: m.text,
      attachments: m.attachments.map((a) => ({ filename: a.filename, mimeType: a.mimeType, source: a.source, size: a.size })),
    }));
    void Storage.setItem(SENT_KEY, JSON.stringify(summary));
  };

  return (
    <View testID="fixture" class="w-full flex-1 bg-background" onKeyDown={(event) => api?.redirectKey(event)}>
      <View class="flex-1 min-h-0 overflow-hidden">
        <View testID="transcript" selectable class="gap-4 px-10 pt-8">
          {transcriptLines.map((line, index) => (
            <Text testID={`line-${index}`} class="text-[14px] leading-[23px] text-foreground select-text">
              {line}
            </Text>
          ))}
        </View>
      </View>
      <View class="w-full px-10 pb-4">
        <Composer
          files={fixtureFiles}
          commands={fixtureCommands}
          autoFocus
          onSend={record}
          onReady={(ready) => (api = ready)}
          onDraftChange={(text) => arrivals.push({ at: TextProbe.now(), length: text.length })}
          onCompositionChange={(text) => {
            compositions.push(text);
            void Storage.setItem(COMPOSITION_KEY, JSON.stringify(compositions));
          }}
          dictation={{
            active: dictating,
            start: (insert) => {
              dictationInsert = insert;
              dictating.set(true);
            },
            stop: () => {
              dictationInsert = undefined;
              dictating.set(false);
            },
          }}
        />
      </View>
    </View>
  );
}
