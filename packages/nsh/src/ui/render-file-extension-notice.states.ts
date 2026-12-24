type NoticeState = {
  id: string;
  width: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  fileKinds: {
    hasUnknownEncoding: boolean;
    suggestExcalidrawExtension: boolean;
  };
};

const suggestion = { hasUnknownEncoding: false, suggestExcalidrawExtension: true };
const unknown = { hasUnknownEncoding: true, suggestExcalidrawExtension: false };

export const fileExtensionNoticeStates: readonly NoticeState[] = [
  { id: "render-file-extension-notice-install", width: 560, locale: "en", direction: "ltr", fileKinds: suggestion },
  { id: "render-file-extension-notice-unknown", width: 560, locale: "en", direction: "ltr", fileKinds: unknown },
  { id: "render-file-extension-notice-priority", width: 560, locale: "en", direction: "ltr", fileKinds: { ...unknown, suggestExcalidrawExtension: true } },
  { id: "render-file-extension-notice-empty", width: 560, locale: "en", direction: "ltr", fileKinds: { ...unknown, hasUnknownEncoding: false } },
  { id: "render-file-extension-notice-install-narrow", width: 244, locale: "en", direction: "ltr", fileKinds: suggestion },
  { id: "render-file-extension-notice-unknown-narrow", width: 320, locale: "en", direction: "ltr", fileKinds: unknown },
  { id: "render-file-extension-notice-install-rtl", width: 560, locale: "ar", direction: "rtl", fileKinds: suggestion },
  { id: "render-file-extension-notice-unknown-rtl", width: 320, locale: "ar", direction: "rtl", fileKinds: unknown },
];
