export type CopyMessageLinkButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const copyMessageLinkButtonLocale = "uk";

export const copyMessageLinkButtonStates: readonly CopyMessageLinkButtonState[] = [
  { id: "copy-message-link-button-base", width: 280, direction: "ltr" },
  { id: "copy-message-link-button-narrow", width: 112, direction: "ltr" },
  { id: "copy-message-link-button-rtl", width: 280, direction: "rtl" },
];
