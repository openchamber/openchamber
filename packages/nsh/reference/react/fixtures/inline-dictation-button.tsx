import * as React from "react";

import { InlineDictationButton } from "@/components/dictation/InlineDictationButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import {
  attachFieldRecording,
  deliverFieldText,
  publishFieldRecording,
  removeFieldRecording,
  useFieldDictationStore,
  useFieldRecording,
} from "@/lib/dictation/fieldDictation";
import type { FieldRecording, FieldRecordingActions } from "@/lib/dictation/fieldDictation";
import { I18nProvider } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useI18nStore } from "@/lib/i18n/store";
import { useConfigStore } from "@/stores/useConfigStore";

import { inlineDictationStatesFor, recordingView } from "../../../src/ui/inline-dictation-button.states";
import type { InlineDictationScenario, InlineDictationState } from "../../../src/ui/inline-dictation-button.states";

function captureActions(recording: FieldRecording): FieldRecordingActions {
  const { id, view, insert } = recording;
  const upload = () => publishFieldRecording(id, recordingView("uploading"));
  return {
    startDictation: async () => {
      await deliverFieldText(insert, "A transcript for this field.");
      upload();
    },
    confirmDictation: async () => { upload(); return null; },
    cancelDictation: async () => { removeFieldRecording(id); },
    retryFailedDictation: async () => { upload(); return null; },
    acceptPartialTranscript: () => {
      void deliverFieldText(insert, view.partialTranscript);
      removeFieldRecording(id);
      return view.partialTranscript;
    },
    discardFailedDictation: () => removeFieldRecording(id),
    subscribeLevel: () => () => undefined,
  };
}

function Field({ state, scenario }: { state: InlineDictationState; scenario: InlineDictationScenario }) {
  const recording = useFieldRecording(state.props.fieldKey);
  const statusShown = scenario !== "unsupported" && recording && recording.view.status !== "idle";
  return (
    <div data-testid={`${state.id}-frame`} dir={scenario === "rtl" ? "rtl" : "ltr"} style={{ width: state.width }}>
      <div ref={(row) => {
        if (!row || statusShown) return;
        row.querySelector("button")?.setAttribute("data-testid", state.id);
      }} data-testid={statusShown ? `${state.id}-status` : undefined} className="flex min-w-0 items-center gap-1">
        <InlineDictationButton {...state.props} onTranscript={() => undefined} />
      </div>
    </div>
  );
}

function trackTooltips() {
  const fixture = document.getElementById("fixture");
  if (!fixture) return;
  const tag = () => {
    const trigger = fixture.querySelector('[data-slot="tooltip-trigger"][data-popup-open]');
    const button = trigger?.querySelector<HTMLButtonElement>("button[data-testid]");
    const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
    if (!button?.dataset.testid || !popup) return;
    popup.setAttribute("data-testid", `${button.dataset.testid}-tooltip`);
    let portal = popup;
    while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
      portal = portal.parentElement;
    }
    if (portal.parentElement === document.body) fixture.append(portal);
  };
  const observer = new MutationObserver(tag);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
  return () => observer.disconnect();
}

function Scenario({ scenario }: { scenario: InlineDictationScenario }) {
  const [ready, setReady] = React.useState(false);
  const [states] = React.useState(() => inlineDictationStatesFor(
    scenario,
    new URLSearchParams(location.search).get("state") ?? (location.hash.slice(1) || undefined),
  ));
  React.useLayoutEffect(() => {
    const { dictationEnabled } = useConfigStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const initialRecordings = useFieldDictationStore.getState().recordings;
    const mediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const vscode = Object.getOwnPropertyDescriptor(window, "__VSCODE_CONFIG__");
    if (!navigator.mediaDevices?.getUserMedia && scenario !== "unsupported") {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: async () => { throw new Error("The fixture does not capture audio"); } },
      });
    }
    if (scenario === "unsupported") Object.defineProperty(window, "__VSCODE_CONFIG__", { configurable: true, value: {} });
    if (scenario === "rtl") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    useConfigStore.setState({ dictationEnabled: scenario !== "settings-off" });
    useFieldDictationStore.setState({
      recordings: states.flatMap(({ props, view, withActions }, index) => {
        if (!view) return [];
        const recording: FieldRecording = { ...props, view, id: -1 - index, insert: () => undefined, actions: null };
        if (withActions) recording.actions = captureActions(recording);
        return [recording];
      }),
    });
    const detach = useFieldDictationStore.subscribe(({ recordings }) => {
      for (const recording of recordings) {
        if (recording.id > 0 && !recording.actions) attachFieldRecording(recording.id, captureActions(recording));
      }
    });
    const untag = trackTooltips();
    setReady(true);
    return () => {
      untag?.();
      detach();
      useFieldDictationStore.setState({ recordings: initialRecordings });
      useConfigStore.setState({ dictationEnabled });
      useI18nStore.setState({ locale, dictionary });
      if (mediaDevices) Object.defineProperty(navigator, "mediaDevices", mediaDevices);
      else Reflect.deleteProperty(navigator, "mediaDevices");
      if (vscode) Object.defineProperty(window, "__VSCODE_CONFIG__", vscode);
      else Reflect.deleteProperty(window, "__VSCODE_CONFIG__");
    };
  }, [scenario, states]);

  return ready ? (
    <I18nProvider>
      <ThemeSystemProvider>
        <TooltipProvider delayDuration={300} skipDelayDuration={150}>
          <div className="flex flex-col items-start gap-3 p-12" dir="ltr">
            {states.map((state) => <Field key={state.id} state={state} scenario={scenario} />)}
          </div>
        </TooltipProvider>
      </ThemeSystemProvider>
    </I18nProvider>
  ) : null;
}

export function InlineDictationButtonFixture() {
  return <Scenario scenario="matrix" />;
}

export function InlineDictationSettingsOffFixture() {
  return <Scenario scenario="settings-off" />;
}

export function InlineDictationUnsupportedFixture() {
  return <Scenario scenario="unsupported" />;
}

export function InlineDictationRtlFixture() {
  return <Scenario scenario="rtl" />;
}
