import { platform } from "nsh";
import type { Accessor } from "nsh";
import { flushSync } from "react-dom";

import { useFieldRecordingEngine } from "@/hooks/useFieldRecordingEngine";
import {
  cancelFieldDictation, finishFieldDictation, publishFieldRecording, startFieldDictation as startRecording, useFieldDictationStore,
  type DictationStatusActions, type FieldRecording, type FieldRecordingView,
} from "@/lib/dictation/fieldDictation";
import { I18nContext } from "@/lib/i18n/react-context";

import { memo, select } from "../../state/bind";
import { createElement, useEffect, useLayoutEffect, useState } from "../../state/hooks/react";
import type { FunctionComponent } from "../../state/hooks/fiber-types";
import { createHookRoot } from "../../state/hooks/roots";
import { provide } from "../../state/hooks/use-hook";
import { i18nContextValue } from "../../state/i18n-bridge";
import { FailureActions } from "../../ui/field-dictation-host";
import { plainToast } from "../../ui/toast";
import { t } from "../i18n";
import { connectedDictationClient } from "./connected-client";
import { useModelDownload } from "./model-download-progress";

const DOWNLOADING = "model_download_in_progress";

let shownFailures = 0;

function useRecording({ id, insert, showFailureToast, view, actions }: FieldRecording) {
  useFieldRecordingEngine({ id, insert, client: platform.os === "web" ? undefined : connectedDictationClient() });

  const [modelReady, setModelReady] = useState(false);
  const downloading = view.status === "recording" && view.errorReason === DOWNLOADING;
  const { arrived } = useModelDownload(downloading && !modelReady);
  useLayoutEffect(() => {
    if (arrived) setModelReady(true);
  }, [arrived]);
  useLayoutEffect(() => {
    if (modelReady && downloading) publishFieldRecording(id, { ...view, error: null, errorReason: null });
  }, [downloading, id, modelReady, view]);

  const failed = view.status === "failed" && showFailureToast !== false;
  const { error } = view;
  const hasPartial = view.partialTranscript.trim().length > 0;
  useEffect(() => {
    if (!failed || !actions) return;
    shownFailures += 1;
    const toastId = `field-dictation-failure-${shownFailures}`;
    plainToast.error(t("chat.dictation.failed"), {
      id: toastId,
      description: error ?? undefined,
      duration: Number.POSITIVE_INFINITY,
      pinned: true,
      body: () => <FailureActions actions={actions} hasPartial={hasPartial} />,
    });
    return () => plainToast.dismiss(toastId);
  }, [actions, error, failed, hasPartial]);
}

const i18n = provide(I18nContext, i18nContextValue);
const engines = new Map<number, FunctionComponent>();

function engineOf(started: FieldRecording): FunctionComponent {
  const { id } = started;
  const known = engines.get(id);
  if (known) return known;
  const Engine: FunctionComponent = () => {
    const recording = useFieldDictationStore((state) => state.recordings.find((entry) => entry.id === id)) ?? started;
    i18n.push();
    try {
      useRecording(recording);
    } finally {
      i18n.pop();
    }
    useEffect(() => () => { engines.delete(id); }, []);
    return null;
  };
  engines.set(id, Engine);
  return Engine;
}

function Recordings() {
  const recordings = useFieldDictationStore((state) => state.recordings);
  return recordings.map((recording) => createElement(engineOf(recording), { key: recording.id }));
}

let mounted = false;

export const startFieldDictation: typeof startRecording = (target) => {
  if (!mounted) {
    mounted = true;
    const root = createHookRoot(null, null);
    flushSync(() => root.render(createElement(Recordings)));
  }
  startRecording(target);
};

export type ShownFieldRecording = { view: FieldRecordingView; actions: DictationStatusActions | null };

export function fieldRecording(fieldKey: Accessor<string>): Accessor<ShownFieldRecording | undefined> {
  const recording = select(useFieldDictationStore, ({ recordings }) => recordings.filter((entry) => entry.fieldKey === fieldKey()).at(-1));
  const engine = memo(() => recording()?.actions ?? null);
  const actions = memo((): DictationStatusActions | null => {
    const controls = engine();
    const key = fieldKey();
    return controls && {
      finish: () => finishFieldDictation(key),
      cancel: () => cancelFieldDictation(key),
      retry: () => void controls.retryFailedDictation(),
      discard: () => controls.discardFailedDictation(),
      acceptPartial: () => { controls.acceptPartialTranscript(); },
      subscribeLevel: controls.subscribeLevel,
    };
  });
  return () => {
    const current = recording();
    return current && { view: current.view, actions: actions() };
  };
}

export const fieldDictating = (fieldKey: Accessor<string>): Accessor<boolean> =>
  select(useFieldDictationStore, ({ recordings }) => recordings.some((entry) => entry.fieldKey === fieldKey()));
