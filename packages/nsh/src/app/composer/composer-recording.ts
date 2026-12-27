import { cleanup, platform, signal, untracked } from "nsh";
import { flushSync } from "react-dom";

import { followMovedNewSessionDraft, type DictationOrigin } from "@/components/chat/composer/state/useDictationOrigin";
import { useDictation } from "@/hooks/useDictation";
import { getChatDraftIdentityKey, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import type { DictationStatusActions, FieldRecordingView } from "@/lib/dictation/fieldDictation";

import { connectedDictationClient } from "../../lib/dictation/connected-client";
import { useModelDownload } from "../../lib/dictation/model-download-progress";
import { t } from "../../lib/i18n";
import { createElement, useLayoutEffect, useRef } from "../../state/hooks/react";
import { createHookRoot } from "../../state/hooks/roots";
import type { ComposerDictationEngine, DictationToggleRequest } from "../../ui/composer-dictation";
import { toast } from "../../ui/toast";

type Action = "insert" | "send";

export type RecordingComposer = {
  place: () => DictationOrigin;
  insert: (text: string) => void;
  send: (text: string) => void;
  keep: (identity: ChatDraftIdentity, text: string) => void;
};

const IDLE: FieldRecordingView = { status: "idle", duration: 0, error: null, errorReason: null, partialTranscript: "" };
const LEFT_BEHIND_MS = 1000;

const view = signal<FieldRecordingView>(IDLE);
const downloadPercent = signal<number | null>(null);
const toggle = signal<(DictationToggleRequest & { target: RecordingComposer | null }) | null>(null);
type OriginSlot = { current: DictationOrigin | null };

const origin: OriginSlot = { current: null };
let controls: ReturnType<typeof useDictation> | null = null;
let composer: RecordingComposer | null = null;
const owner = signal<RecordingComposer | null>(null);
const waiting: RecordingComposer[] = [];
const asides = new WeakSet<RecordingComposer>();
let focusedComposer: RecordingComposer | null = null;
let keepForOrigin: RecordingComposer["keep"] | null = null;
let sendTarget: DictationOrigin | null = null;
let sendOrigin: DictationOrigin | null = null;
let action: Action = "insert";

const sameIdentity = (left: ChatDraftIdentity, right: ChatDraftIdentity | null) =>
  right !== null && getChatDraftIdentityKey(left) === getChatDraftIdentityKey(right);

const samePlace = (from: DictationOrigin, here: DictationOrigin) =>
  (from.newSessionDraftId !== null && from.newSessionDraftId === here.newSessionDraftId && from.identity?.runtimeKey === here.identity?.runtimeKey)
  || (from.identity !== null && sameIdentity(from.identity, here.identity));

function deliver(text: string) {
  const asked = action;
  const from = origin.current;
  const target = sendTarget;
  const movedSinceSend = target !== null && sendOrigin !== from;
  const keep = keepForOrigin;
  action = "insert";
  origin.current = sendTarget = sendOrigin = null;
  const shown = composer;
  const here = shown ? untracked(shown.place) : null;
  if (from?.identity && !(here && samePlace(from, here))) {
    keep?.(from.identity, text.trim());
    toast.info(t("chat.chatInput.toast.dictationKeptForOriginalSession"));
    return;
  }
  if (!shown || !here) return;
  const targetMoved = movedSinceSend || Boolean(target?.identity && !sameIdentity(target.identity, here.identity));
  if (asked === "send" && !targetMoved) shown.send(text);
  else shown.insert(text);
}

function Recorder() {
  const dictation = useDictation({ onTranscript: deliver }, platform.os === "web" ? undefined : connectedDictationClient());
  controls = dictation;
  const { status, duration, partialTranscript } = dictation;
  const { percent, arrived } = useModelDownload(status === "recording" && dictation.errorReason === "model_download_in_progress");
  const error = arrived ? null : dictation.error;
  const errorReason = arrived ? null : dictation.errorReason;
  useLayoutEffect(() => view.set({ status, duration, error, errorReason, partialTranscript }), [status, duration, error, errorReason, partialTranscript]);
  useLayoutEffect(() => downloadPercent.set(percent), [percent]);
  const seenActive = useRef(false);
  useLayoutEffect(() => {
    if (status === "idle" && seenActive.current) give(nextComposer());
    if (status !== "idle") seenActive.current = true;
    else if (seenActive.current && error && errorReason !== "model_download_in_progress") {
      seenActive.current = false;
      toast.error(t("chat.dictation.failed"), { description: error });
    }
  }, [status, error, errorReason]);
  return null;
}

function recorder() {
  if (!controls) {
    const root = createHookRoot(null, null);
    flushSync(() => root.render(createElement(Recorder)));
  }
  return controls;
}

const confirm = (next: Action) => {
  void controls?.confirmDictation(() => {
    action = next;
    if (next !== "send") return;
    sendTarget = composer ? untracked(composer.place) : null;
    sendOrigin = origin.current;
  });
};

const cancel = () => void controls?.cancelDictation();
const retry = () => {
  action = "insert";
  void controls?.retryFailedDictation();
};
const acceptPartial = () => {
  action = "insert";
  controls?.acceptPartialTranscript();
};
const discard = () => controls?.discardFailedDictation();
const subscribeLevel: DictationStatusActions["subscribeLevel"] = (listener) => controls?.subscribeLevel(listener) ?? (() => undefined);

export const composerRecordingEngine: ComposerDictationEngine = {
  get status() { return view().status; },
  get partialTranscript() { return view().partialTranscript; },
  get duration() { return view().duration; },
  get error() { return view().error; },
  get errorReason() { return view().errorReason; },
  subscribeLevel,
  startDictation: () => {
    origin.current = composer ? untracked(composer.place) : null;
    keepForOrigin = composer?.keep ?? null;
    sendTarget = sendOrigin = null;
    action = "insert";
    void recorder()?.startDictation();
  },
  confirmDictation: confirm,
  cancelDictation: cancel,
  retryFailedDictation: retry,
  acceptPartialTranscript: acceptPartial,
  discardFailedDictation: discard,
};

const recordingActions: DictationStatusActions = { finish: () => confirm("insert"), cancel, retry, discard, acceptPartial, subscribeLevel };

export const recordingDownloadPercent = () => downloadPercent();
export const recordingActive = () => view().status !== "idle";
export const recordingToggle = (own: RecordingComposer) => {
  const request = toggle();
  return request && (request.target === null || request.target === own) ? request : null;
};

export const mainComposerRecording = () =>
  recordingActive() && !recordedAside() ? { ownerId: "composer", slotId: "composer", view: view(), actions: recordingActions } : null;

const recordedAside = () => {
  const recording = owner();
  return recording !== null && asides.has(recording);
};

export function requestRecordingToggle(startOnly = false) {
  toggle.set({ id: (untracked(toggle)?.id ?? 0) + 1, startOnly, target: composer });
}

export function followMovedRecording(draftId: number, identity: ChatDraftIdentity | null) {
  followMovedNewSessionDraft(origin, { newSessionDraftId: draftId, identity });
}

export const ownsRecorder = (own: RecordingComposer) => owner() === own;

const give = (next: RecordingComposer | null) => {
  composer = next;
  owner.set(next);
};
const nextComposer = () => (focusedComposer && waiting.includes(focusedComposer) ? focusedComposer : waiting.at(-1) ?? null);

export function takeRecorder(next: RecordingComposer) {
  if (!untracked(recordingActive) && waiting.includes(next)) give(next);
}

export function focusRecordingComposer(shown: RecordingComposer, focused: boolean) {
  if (focused) focusedComposer = shown;
  else if (focusedComposer === shown) focusedComposer = null;
  else return;
  if (!untracked(recordingActive)) give(nextComposer());
}

export function showRecordingComposer(shown: RecordingComposer, aside = false) {
  if (aside) {
    asides.add(shown);
    waiting.unshift(shown);
  } else waiting.push(shown);
  if (!untracked(recordingActive)) give(nextComposer());
  else if (!aside && !(composer && asides.has(composer))) give(shown);
  cleanup(() => {
    waiting.splice(waiting.indexOf(shown), 1);
    if (composer !== shown) return;
    const next = untracked(recordingActive) ? null : nextComposer();
    give(next);
    if (next) return;
    setTimeout(() => {
      if (composer !== null) return;
      if (view().status === "recording") confirm("insert");
      give(nextComposer());
    }, LEFT_BEHIND_MS);
  });
}
