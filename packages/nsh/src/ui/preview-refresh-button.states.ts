export const PREVIEW_REFRESH_LOCALE = "de";
export const PREVIEW_REFRESH_DURATION = 10_000;

export type PreviewRefreshButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  className?: string;
  rejects?: boolean;
};

export const previewRefreshButtonStates: readonly PreviewRefreshButtonState[] = [
  { id: "preview-refresh-button-base", width: 320, direction: "ltr" },
  { id: "preview-refresh-button-narrow", width: 128, direction: "ltr", className: "ms-auto", rejects: true },
  { id: "preview-refresh-button-rtl", width: 320, direction: "rtl", className: "ms-auto" },
];
