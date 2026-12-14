import type { MobileKeepScreenAwake } from "@/stores/useUIStore";

export const mobileAppSettingsUnit = "mobile-app-settings";

type Frame = {
  id: string;
  width: number;
};

type MobileAppSettingsState = {
  id: string;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  value: MobileKeepScreenAwake;
  props: {
    canKeepScreenAwake?: boolean;
  };
  frames: readonly Frame[];
};

export const mobileAppSettingsStates: readonly MobileAppSettingsState[] = [
  {
    id: mobileAppSettingsUnit,
    locale: "en",
    direction: "ltr",
    value: "off",
    props: { canKeepScreenAwake: true },
    frames: [
      { id: mobileAppSettingsUnit, width: 360 },
      { id: "mobile-app-settings-narrow", width: 160 },
    ],
  },
  {
    id: "mobile-app-settings-selected-working",
    locale: "en",
    direction: "ltr",
    value: "working",
    props: { canKeepScreenAwake: true },
    frames: [{ id: "mobile-app-settings-selected-working", width: 360 }],
  },
  {
    id: "mobile-app-settings-selected-always",
    locale: "en",
    direction: "ltr",
    value: "always",
    props: { canKeepScreenAwake: true },
    frames: [{ id: "mobile-app-settings-selected-always", width: 360 }],
  },
  {
    id: "mobile-app-settings-unavailable",
    locale: "en",
    direction: "ltr",
    value: "always",
    props: {},
    frames: [{ id: "mobile-app-settings-unavailable", width: 360 }],
  },
  {
    id: "mobile-app-settings-rtl-closed",
    locale: "ar",
    direction: "rtl",
    value: "working",
    props: { canKeepScreenAwake: true },
    frames: [{ id: "mobile-app-settings-rtl", width: 360 }],
  },
];
