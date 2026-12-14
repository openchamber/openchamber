export type AppStartupOverlayState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  slow?: boolean;
  props: { ready: boolean; animated?: boolean };
};

export const STARTUP_FRAME_HEIGHT = 352;
export const STARTUP_HINT_DELAY = 10_000;

export const appStartupOverlayStates: readonly AppStartupOverlayState[] = [
  { id: "app-startup-overlay-loading", width: 252, direction: "ltr", props: { ready: false } },
  { id: "app-startup-overlay-animated", width: 252, direction: "ltr", props: { ready: false, animated: true } },
  { id: "app-startup-overlay-narrow", width: 164, direction: "rtl", slow: true, props: { ready: false } },
  { id: "app-startup-overlay-rtl", width: 252, direction: "rtl", slow: true, props: { ready: false } },
  { id: "app-startup-overlay-ready", width: 252, direction: "ltr", props: { ready: true } },
];

export const startupTimeline = {
  state: "app-startup-overlay-loading",
  underlay: "app-startup-overlay-underlay",
  pressed: "app-startup-overlay-underlay-pressed",
  toggleReady: "r",
  captureAfterFade: 350,
};
