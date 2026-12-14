export type AttachmentPickerInputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  disabled?: boolean;
  longLabel?: boolean;
  replaceDraftOnFirstPick?: boolean;
  callbackRef?: boolean;
  props: {
    camera?: boolean;
  };
};

export const attachmentPickerFixtureLocale = "es";

export function attachmentPickerLabelKey(state: AttachmentPickerInputState) {
  if (state.longLabel) return "chat.chatInput.drop.attachFiles";
  return state.props.camera ? "chat.chatInput.actions.takePhoto" : "chat.chatInput.actions.attachFiles";
}

export const composerAttachmentPickerInputStates: readonly AttachmentPickerInputState[] = [
  { id: "composer-attachment-picker-input-base", width: 320, direction: "ltr", props: {} },
  { id: "composer-attachment-picker-input-camera", width: 320, direction: "ltr", props: { camera: true } },
  { id: "composer-attachment-picker-input-replacement-draft", width: 320, direction: "ltr", replaceDraftOnFirstPick: true, props: { camera: true } },
  { id: "composer-attachment-picker-input-callback-ref", width: 320, direction: "ltr", callbackRef: true, props: {} },
  { id: "composer-attachment-picker-input-disabled", width: 320, direction: "ltr", disabled: true, props: {} },
  { id: "composer-attachment-picker-input-narrow", width: 240, direction: "ltr", longLabel: true, props: { camera: false } },
  { id: "composer-attachment-picker-input-rtl", width: 320, direction: "rtl", props: { camera: true } },
];
