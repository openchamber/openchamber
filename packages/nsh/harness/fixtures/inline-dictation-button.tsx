import { cleanup, host, platform, signal, View } from "nsh";
import type { DictationStatusActions } from "@/lib/dictation/fieldDictation";
import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { InlineDictationButton } from "../../src/ui/inline-dictation-button";
import type { InlineDictationButtonProps } from "../../src/ui/inline-dictation-button";
import { inlineDictationStatesFor, recordingView } from "../../src/ui/inline-dictation-button.states";
import type { InlineDictationScenario, InlineDictationState } from "../../src/ui/inline-dictation-button.states";
import { probe } from "../probe";

const transcript = "A transcript for this field.";

function Field(props: { state: InlineDictationState; supported: boolean; rtl: boolean }) {
  const { state } = props;
  const view = signal(state.view);
  const insert = (text: string) => probe(`${state.id}:transcript:${text}`)();
  const settle = (name: string, status: "idle" | "uploading") => {
    probe(`${state.id}:${name}`)();
    view.set(status === "idle" ? undefined : recordingView(status));
  };
  const actions: DictationStatusActions = {
    cancel: () => settle("cancel", "idle"),
    finish: () => settle("finish", "uploading"),
    retry: () => settle("retry", "uploading"),
    discard: () => settle("discard", "idle"),
    acceptPartial: () => {
      insert(view()?.partialTranscript ?? "");
      settle("acceptPartial", "idle");
    },
    subscribeLevel: () => () => undefined,
  };
  const start: NonNullable<InlineDictationButtonProps["startFieldDictation"]> = (target) => {
    probe(`${state.id}:start:${target.fieldKey}:${target.panelKey}:${target.showFailureToast}`)();
    if (view()?.status === "idle") return;
    void target.insert(transcript);
    view.set(recordingView("uploading"));
  };
  const recording = () => {
    const current = view();
    return current && { view: current, actions: state.withActions ? actions : null };
  };
  const statusShown = () => props.supported && view() !== undefined && view()?.status !== "idle";

  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: props.rtl ? "rtl" : "ltr" }}>
      <View testID={statusShown() ? `${state.id}-status` : undefined} class="flex-row min-w-0 items-center gap-1">
        <InlineDictationButton
          {...state.props}
          testID={state.id}
          supported={props.supported}
          recording={recording()}
          startFieldDictation={start}
          onTranscript={insert}
        />
      </View>
    </View>
  );
}

function InlineDictationScenarioFixture(scenario: InlineDictationScenario) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const rtl = scenario === "rtl";
  const ready = signal(!rtl);
  if (rtl) void showLocale("ar").then((loaded) => ready.set(loaded));

  const { dictationEnabled } = useConfigStore.getState();
  useConfigStore.setState({ dictationEnabled: scenario !== "settings-off" });
  cleanup(() => useConfigStore.setState({ dictationEnabled }));

  const states = inlineDictationStatesFor(scenario, String(host.params.state ?? ""));
  return (
    <View testID={ready() ? "fixture" : undefined} class="self-start items-start gap-3 bg-background p-12 text-foreground">
      {ready() ? states.map((state) => <Field state={state} rtl={rtl} supported={scenario !== "unsupported"} />) : null}
    </View>
  );
}

export function InlineDictationButtonFixture() {
  return InlineDictationScenarioFixture("matrix");
}

export function InlineDictationSettingsOffFixture() {
  return InlineDictationScenarioFixture("settings-off");
}

export function InlineDictationUnsupportedFixture() {
  return InlineDictationScenarioFixture("unsupported");
}

export function InlineDictationRtlFixture() {
  return InlineDictationScenarioFixture("rtl");
}
