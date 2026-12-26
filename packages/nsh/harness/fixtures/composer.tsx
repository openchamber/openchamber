import "../../src/host/install";
import { host, platform, signal, Storage, Text, View } from "nsh";
import { TextProbe } from "openchamber-native";
import type { ImeStep } from "openchamber-native";

import { Composer } from "../../src/ui/composer/Composer";
import type { PasteChoice } from "../../src/ui/composer/editor-files";
import { LargeTextPasteChoice } from "../../src/ui/large-text-paste-choice";
import { Toaster } from "../../src/ui/sonner";
import type { ComposerApi, ComposerMessage } from "../../src/ui/composer/Composer";
import type { Attachment } from "../../src/ui/composer/attachments";
import {
  fixtureAgents,
  fixtureCommands,
  fixtureFiles,
  fixtureHistory,
  fixtureSessions,
  fixtureSkills,
  fixtureSnippets,
  transcriptLines,
} from "../../src/ui/composer/composer.states";

export const SENT_KEY = "__sent__";
export const PROBE_KEY = "__text_probe__";
export const COMPOSITION_KEY = "__composition__";
export const DECORATIONS_KEY = "__decorations__";
export const DRAFT_KEY = "__composer_draft__";
export const OS_KEY = "__os__";

type Arrival = { at: number; length: number };

export function ComposerFixture() {
  const sent: ComposerMessage[] = [];
  const dictating = signal(false);
  const expanded = signal(false);
  const offer = signal<PasteChoice | null>(null);
  const compositions: (string | null)[] = [];
  let arrivals: Arrival[] = [];
  let dictationInsert: ((text: string) => void) | undefined;
  let api: ComposerApi | undefined;

  void Storage.setItem(OS_KEY, platform.os);

  host.on<string>("composer.fill", (text) => api?.setText(text));
  host.on<{ text: string; attachments: Attachment[] }>("composer.restore", (message) => api?.setDraft(message));
  host.on<string>("dictation.hear", (text) => dictationInsert?.(text));
  host.on("composer.focus", () => api?.focus());
  const photo = () => ({ name: "photo.png", mimeType: "image/png", size: 3, file: new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" }) });
  const inputShown = signal(host.params.withoutInput !== "1");
  host.on("composer.attachPhoto", () => api?.attach([photo()]));
  host.on<string>("composer.restoreSelected", (text) => api?.setDraft({ text, attachments: [] }, true));
  host.on("composer.showInput", () => inputShown.set(true));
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
    if (host.params.rejectSend === "1") return false;
    sent.push(message);
    const summary = sent.map((m) => ({
      text: m.text,
      attachments: m.attachments.map((a) => ({ filename: a.filename, mimeType: a.mimeType, source: a.source, size: a.size })),
    }));
    void Storage.setItem(SENT_KEY, JSON.stringify(summary));
  };

  const composer = (
    <Composer
      inputShown={inputShown()}
      onLargePasteOfferChange={(choice) => offer.set(choice)}
      bare={host.params.bare === "true"}
      textOnly={host.params.textOnly === "1"}
      files={fixtureFiles}
      commands={fixtureCommands}
      skills={fixtureSkills}
      snippets={fixtureSnippets}
      agents={fixtureAgents}
      sessions={fixtureSessions}
      history={() => ({
        values: [...(host.params.history === "none" ? [] : fixtureHistory.map((text) => ({ text, attachments: [] }))), ...sent],
        identity: "fixture",
      })}
      onExpandedChange={(next) => expanded.set(next)}
      onDecorations={
        host.params.decorations === "record"
          ? (list) => void Storage.setItem(DECORATIONS_KEY, JSON.stringify(list))
          : undefined
      }
      autoFocus
      onSend={record}
      onReady={(ready) => (api = ready)}
      onDraftChange={(text) => {
        arrivals.push({ at: TextProbe.now(), length: text.length });
        if (host.params.recordDraft === "1") void Storage.setItem(DRAFT_KEY, text);
      }}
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
  );

  return (
    <View testID="fixture" class="w-full flex-1 bg-background" onKeyDown={(event) => api?.redirectKey(event)}>
      <View class={expanded() ? "h-0 overflow-hidden" : "flex-1 min-h-0 overflow-hidden"}>
        <View testID="transcript" selectable class="gap-4 px-10 pt-8">
          {transcriptLines.map((line, index) => (
            <Text testID={`line-${index}`} class="text-[14px] leading-[23px] text-foreground select-text">
              {line}
            </Text>
          ))}
        </View>
      </View>
      <View class={`w-full px-10 pb-4 ${expanded() ? "flex-1 pt-6" : ""}`}>
        <If when={offer()}>
          {(choice) => <LargeTextPasteChoice testID="paste-offer" kind={choice().kind} takeFocus
            onChoose={(action, chosen) => choice().resolve(action, chosen)}
            onTypeThrough={(text) => choice().resolve("inline", true, text)} />}
        </If>
        <If when={inputShown()}>{composer}</If>
      </View>
      <Toaster />
    </View>
  );
}
