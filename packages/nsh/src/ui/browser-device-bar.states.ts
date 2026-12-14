import { FILL_VIEWPORT, VIEWPORT_PRESETS, presetViewport } from "@/lib/browser/viewport";
import type { BrowserDeviceBarProps } from "./browser-device-bar";

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<BrowserDeviceBarProps, "viewport" | "colorScheme" | "scale" | "panelSize" | "presetDefaultOpen">;
};

export const deviceBarLocale = "fr";
export const deviceBarPresetIds = ["responsive", ...VIEWPORT_PRESETS.map(({ id }) => id)];

const fill = { viewport: FILL_VIEWPORT, colorScheme: "system", scale: 1, panelSize: { width: 593.5, height: 479.4 } } as const;
const phone = { ...fill, viewport: presetViewport("iphone-14-pro-max") ?? FILL_VIEWPORT };
const frame = { width: 560, direction: "ltr" } as const;

export const browserDeviceBarStates: readonly Frame[] = [
  { ...frame, id: "browser-device-bar-fill", props: fill },
  { ...frame, id: "browser-device-bar-preset", props: { ...phone, colorScheme: "light", scale: 0.674 } },
  {
    ...frame,
    id: "browser-device-bar-custom",
    props: { ...fill, viewport: { kind: "custom", width: 3840, height: 240 }, colorScheme: "dark" },
  },
  {
    ...frame,
    id: "browser-device-bar-unmeasured",
    props: { ...fill, panelSize: { width: 0, height: 0 } },
  },
  { ...frame, id: "browser-device-bar-narrow", width: 425, props: phone },
  { ...frame, id: "browser-device-bar-rtl", direction: "rtl", props: { ...phone, scale: 0.99 } },
  { ...frame, id: "browser-device-bar-open", props: { ...phone, presetDefaultOpen: true } },
];
