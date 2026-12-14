import type { DictationClient } from "@/lib/dictation/dictation-client";
import type { FieldRecording, FieldRecordingActions } from "@/lib/dictation/fieldDictation";
import { computed, effect, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";

export type FieldDictationHostProps = {
  client?: DictationClient;
  recordings?: readonly FieldRecording[];
  deliveries?: number;
  mountRecording?: (options: Pick<FieldRecording, "id" | "insert"> & { client?: DictationClient }) => void | (() => void);
  onRecordingsBusyChange?: (busy: boolean) => void;
  testID?: string;
};

function FailureNotice(props: {
  error: string | null;
  actions: FieldRecordingActions;
  hasPartial: boolean;
  testID?: string;
}) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return (
    <View testID={props.testID} accessibilityLiveRegion="polite">
      <View testID={part("title")} class="py-0.5">
        <Text class="self-start text-[13.5px] leading-[20px] font-medium">{t("chat.dictation.failed")}</Text>
      </View>
      <View testID={part("description")} class="text-muted-foreground text-[12.5px] leading-[18px]">
        {props.error ? <Text>{props.error}</Text> : null}
        <View testID={part("actions")} class="mt-2 flex-row flex-wrap gap-1">
          <Button
            testID={part("recover")}
            variant="ghost"
            size="xs"
            label={t(props.hasPartial ? "chat.dictation.insert" : "chat.dictation.discard")}
            onPress={() => {
              if (props.hasPartial) props.actions.acceptPartialTranscript();
              else props.actions.discardFailedDictation();
            }}
          />
          <Button
            testID={part("retry")}
            variant="outline"
            size="xs"
            label={t("chat.dictation.retry")}
            onPress={() => void props.actions.retryFailedDictation()}
          />
        </View>
      </View>
    </View>
  );
}

function FieldRecordingEngine(props: {
  recording: FieldRecording;
  client?: DictationClient;
  mountRecording?: FieldDictationHostProps["mountRecording"];
  testID?: string;
}) {
  const id = props.recording.id;
  const insert: FieldRecording["insert"] = (text) => props.recording.insert(text);
  effect(() => props.mountRecording?.({ id, insert, client: props.client }));
  const actions = () => {
    const { actions, view, showFailureToast } = props.recording;
    return showFailureToast !== false && view.status === "failed" ? actions : null;
  };
  return (
    <If when={actions()}>
      {(current) => (
        <FailureNotice
          testID={props.testID}
          actions={current()}
          error={props.recording.view.error}
          hasPartial={props.recording.view.partialTranscript.trim().length > 0}
        />
      )}
    </If>
  );
}

export function FieldDictationHost(props: FieldDictationHostProps) {
  const busy = computed(() => Boolean(props.recordings?.length || (props.deliveries ?? 0) > 0));
  effect(() => props.onRecordingsBusyChange?.(busy()));
  return (
    <Each of={props.recordings ?? []} key={(recording: FieldRecording) => recording.id}>
      {(recording) => (
        <FieldRecordingEngine
          recording={recording()}
          client={props.client}
          mountRecording={props.mountRecording}
          testID={props.testID ? `${props.testID}-${recording().id}` : undefined}
        />
      )}
    </Each>
  );
}
