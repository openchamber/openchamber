import { useCallback, useEffect, useRef } from "react";

import { AttachmentPickerInput } from "@/components/chat/composer/input/ComposerAttachmentPickerInput";
import { useComposerFilePicker } from "@/components/chat/composer/input/useComposerFilePicker";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  attachmentPickerFixtureLocale,
  attachmentPickerLabelKey,
  composerAttachmentPickerInputStates,
  type AttachmentPickerInputState,
} from "../../../src/ui/composer-attachment-picker-input.states";

function PickerFrame({ state }: { state: AttachmentPickerInputState }) {
  const { id, width, direction, disabled, props } = state;
  const ref = useRef<HTMLInputElement>(null);
  const i18n = useI18n();
  const { t } = i18n;
  const replaced = useRef(false);
  const label = t(attachmentPickerLabelKey(state));
  const picker = useComposerFilePicker({
    i18n, runtime: { vscodeApi: undefined },
    fileIntake: { attachFilesWithCitation: async () => {}, trackAttachWork: (work) => work },
  });
  const refCallback = useCallback((input: HTMLInputElement | null) => {
    ref.current = input;
    return () => { if (ref.current === input) ref.current = null; };
  }, []);
  const open = () => {
    if (!props.camera) {
      ref.current?.click();
      return;
    }
    if (state.replaceDraftOnFirstPick && !replaced.current) {
      const original = useSessionUIStore.getState().newSessionDraft;
      if (!original.open) useSessionUIStore.setState({ newSessionDraft: { ...original, open: true } });
      picker.handlePickCameraPhoto();
      useSessionUIStore.setState({ newSessionDraft: { ...original, open: true, draftId: original.draftId + 1 } });
      replaced.current = true;
      return;
    }
    picker.handlePickCameraPhoto();
  };

  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <button
        type="button"
        data-testid={id}
        className="flex h-8 w-full items-center px-2 text-start text-[13px] leading-5 focus-visible:bg-muted focus-visible:outline-none"
        aria-label={label}
        disabled={disabled}
        onClick={open}
      >
        <span className="truncate">{label}</span>
      </button>
      <AttachmentPickerInput
        ref={props.camera ? picker.cameraInputRef : state.callbackRef ? refCallback : ref}
        {...props}
        onChange={props.camera ? picker.handleCameraPhotoSelect : (event) => { event.currentTarget.value = ""; }}
      />
    </div>
  );
}

function PickerFrames() {
  const { locale, setLocale } = useI18n();
  useEffect(() => { void setLocale(attachmentPickerFixtureLocale); }, [setLocale]);
  useEffect(() => {
    const { newSessionDraft } = useSessionUIStore.getState();
    const { attachmentDraftKey } = useInputStore.getState();
    useInputStore.setState({ attachmentDraftKey: "fixture-attachment-slot" });
    return () => {
      useSessionUIStore.setState({ newSessionDraft });
      useInputStore.setState({ attachmentDraftKey });
    };
  }, []);
  if (locale !== attachmentPickerFixtureLocale) return null;

  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      {composerAttachmentPickerInputStates.map((state) => <PickerFrame key={state.id} state={state} />)}
    </div>
  );
}

export function AttachmentPickerInputFixture() {
  return (
    <I18nProvider>
      <PickerFrames />
    </I18nProvider>
  );
}
