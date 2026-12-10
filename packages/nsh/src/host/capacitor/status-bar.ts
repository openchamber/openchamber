import { unimplemented } from "./core";

export const Style = { Dark: "DARK", Light: "LIGHT", Default: "DEFAULT" } as const;

export const StatusBar = {
  async show(): Promise<void> {
    throw unimplemented("StatusBar", "show");
  },
  async setStyle(): Promise<void> {
    throw unimplemented("StatusBar", "setStyle");
  },
  async setBackgroundColor(): Promise<void> {
    throw unimplemented("StatusBar", "setBackgroundColor");
  },
  async setOverlaysWebView(): Promise<void> {
    throw unimplemented("StatusBar", "setOverlaysWebView");
  },
};
