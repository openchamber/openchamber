export type ComposerAttachmentControlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  isVSCode: boolean;
  filesOnly: boolean;
  mobileSheet: boolean;
  settings: boolean;
};

export const COMPOSER_FOOTER_ICON_BUTTON_CLASS = "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground";
export const COMPOSER_ICON_SIZE_CLASS = "h-[18px] w-[18px]";
export const COMPOSER_TRACKER = { provider: "linear", icon: "flow-chart", label: "Link Linear Issue" } as const;
export const COMPOSER_GUEST = { id: "guest_notes", name: "Team notes from the planning board", icon: "sticky-note", mode: "panel" } as const;

const base = { isVSCode: false, filesOnly: false, mobileSheet: false, settings: true };

export const composerAttachmentControlsStates: readonly ComposerAttachmentControlsState[] = [
  { id: "composer-attachment-controls-menu", width: 240, direction: "ltr", ...base },
  { id: "composer-attachment-controls-no-settings", width: 240, direction: "ltr", ...base, settings: false },
  { id: "composer-attachment-controls-vscode", width: 240, direction: "ltr", ...base, isVSCode: true },
  { id: "composer-attachment-controls-files-only", width: 240, direction: "ltr", ...base, filesOnly: true, settings: false },
  { id: "composer-attachment-controls-mobile", width: 240, direction: "ltr", ...base, mobileSheet: true },
  { id: "composer-attachment-controls-rtl", width: 240, direction: "rtl", ...base },
];
