import type { Locale } from "../lib/i18n";

const request = { url: "openchamber://open?vault=Notebook" };
const viewport = { width: 1280, height: 800 };

export type AppLinkConfirmDialogState = {
  id: string;
  width: number;
  height: number;
  locale: Locale;
  direction: "ltr" | "rtl";
  request: { url: string } | null;
};

export const appLinkConfirmDialogStates = {
  open: { id: "app-link-confirm-dialog", ...viewport, locale: "en", direction: "ltr", request },
  closed: { id: "app-link-confirm-dialog-closed", ...viewport, locale: "en", direction: "ltr", request: null },
  narrow: {
    id: "app-link-confirm-dialog-narrow",
    width: 390,
    height: 760,
    locale: "en",
    direction: "ltr",
    request: { url: `openchamber://open?vault=${"NotebookArchive".repeat(12)}` },
  },
  rtl: { id: "app-link-confirm-dialog-rtl", ...viewport, locale: "ar", direction: "rtl", request },
} satisfies Record<string, AppLinkConfirmDialogState>;

export const appLinkConfirmFixtureRequest = { request, scheme: "openchamber" };
