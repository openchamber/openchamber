import type { MobileHeaderDraft } from "@/apps/mobileRequestHeaders";

export type MobileConnectionHeadersState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "uk" | "ar";
  props: {
    value: MobileHeaderDraft[];
    disabled?: boolean;
  };
};

const filled: MobileHeaderDraft[] = [
  { id: "proxy", name: "X-Proxy-Token", value: "fixture-secret" },
  { id: "team", name: "X-Team", value: "" },
];

const long: MobileHeaderDraft[] = [
  { id: "long", name: "X-Corporate-Reverse-Proxy-Authentication-Assertion", value: "a-very-long-proxy-secret-value-that-overflows-the-field" },
];

const base = { width: 360, direction: "ltr", locale: "en" } as const;

export const mobileConnectionHeadersStates: readonly MobileConnectionHeadersState[] = [
  { ...base, id: "mobile-connection-headers-base", props: { value: filled } },
  { ...base, id: "mobile-connection-headers-empty", props: { value: [] } },
  { ...base, id: "mobile-connection-headers-disabled", props: { value: filled, disabled: true } },
  { ...base, id: "mobile-connection-headers-long", props: { value: long } },
  { ...base, id: "mobile-connection-headers-narrow", width: 200, props: { value: filled } },
  { ...base, id: "mobile-connection-headers-rtl", direction: "rtl", props: { value: filled } },
];

export const mobileConnectionHeadersLocaleStates: readonly MobileConnectionHeadersState[] = [
  { ...base, id: "mobile-connection-headers-uk", locale: "uk", props: { value: long } },
  { ...base, id: "mobile-connection-headers-ar", direction: "rtl", locale: "ar", props: { value: filled } },
];

export function mobileConnectionHeadersSelectedStates(state: string | undefined): readonly MobileConnectionHeadersState[] {
  const localized = mobileConnectionHeadersLocaleStates.find((entry) => entry.id === state);
  return localized ? [localized] : mobileConnectionHeadersStates;
}
