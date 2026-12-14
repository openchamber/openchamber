import type { MobileAppUpdateToastProps } from "./mobile-app-update-toast";

export const mobileUpdateFixture = { width: 1280, height: 800 };
export const mobileUpdateToastID = "mobile-app-update-available";
export const mobileUpdateDismissedKey = "mobile-app-update-toast-dismissed-version";
export const mobileUpdateDownloadUrl = "https://example.test/openchamber.apk";

type State = {
  id: string;
  width: number;
  locale: "en" | "ar";
  props: MobileAppUpdateToastProps;
  shown: boolean;
  previouslyDismissed?: boolean;
};

const available = {
  clientPlatform: "android",
  runtimeType: "mobile",
  available: true,
  version: "2.10.0",
  downloadUrl: mobileUpdateDownloadUrl,
} as const;

export const mobileAppUpdateToastStates: readonly State[] = [
  { id: "base", width: 356, locale: "en", props: available, shown: true },
  { id: "narrow", width: 288, locale: "en", props: { ...available, version: "2.10.1-android.2026.12.10" }, shown: true },
  { id: "rtl", width: 356, locale: "ar", props: { ...available, version: "2.10.2-android.2026.12.10" }, shown: true },
  { id: "unavailable", width: 356, locale: "en", props: { ...available, available: false }, shown: false },
  { id: "other-platform", width: 356, locale: "en", props: { ...available, clientPlatform: "ios", version: "2.10.3" }, shown: false },
  { id: "other-runtime", width: 356, locale: "en", props: { ...available, runtimeType: "web" }, shown: false },
  { id: "no-version", width: 356, locale: "en", props: { ...available, version: undefined }, shown: false },
  { id: "no-url", width: 356, locale: "en", props: { ...available, downloadUrl: undefined }, shown: false },
  { id: "dismissed", width: 356, locale: "en", props: { ...available, version: "2.9.0" }, shown: false, previouslyDismissed: true },
];

export function mobileUpdateState(id?: string | null): State {
  return mobileAppUpdateToastStates.find((state) => state.id === id) ?? mobileAppUpdateToastStates[0]!;
}

export function mobileUpdateID(id: string) {
  return `mobile-app-update-toast-${id}`;
}

export function mobileUpdateOffset(width: number) {
  return width < 356 ? (mobileUpdateFixture.width - width) / 2 : 16;
}
