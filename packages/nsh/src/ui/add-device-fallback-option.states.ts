import type { AddDeviceFallbackOptionProps } from "./add-device-fallback-option";

export type AddDeviceFallbackOptionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<AddDeviceFallbackOptionProps, "transport" | "hasLanUrl" | "checked">;
};

export const addDeviceFallbackOptionFixtureLocale = "ar";

export const addDeviceFallbackOptionStates: readonly AddDeviceFallbackOptionState[] = [
  { id: "add-device-fallback-option-lan-off", width: 480, direction: "ltr", props: { transport: "lan", hasLanUrl: true, checked: false } },
  { id: "add-device-fallback-option-lan-on", width: 480, direction: "ltr", props: { transport: "lan", hasLanUrl: true, checked: true } },
  { id: "add-device-fallback-option-relay-off", width: 480, direction: "ltr", props: { transport: "relay", hasLanUrl: true, checked: false } },
  { id: "add-device-fallback-option-relay-on", width: 480, direction: "ltr", props: { transport: "relay", hasLanUrl: true, checked: true } },
  { id: "add-device-fallback-option-local", width: 480, direction: "ltr", props: { transport: "local", hasLanUrl: true, checked: true } },
  { id: "add-device-fallback-option-relay-only", width: 480, direction: "ltr", props: { transport: "relay", hasLanUrl: false, checked: true } },
  { id: "add-device-fallback-option-narrow", width: 220, direction: "ltr", props: { transport: "lan", hasLanUrl: false, checked: false } },
  { id: "add-device-fallback-option-rtl", width: 480, direction: "rtl", props: { transport: "lan", hasLanUrl: true, checked: false } },
];
