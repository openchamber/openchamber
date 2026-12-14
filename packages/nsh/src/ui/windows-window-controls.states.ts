import type { DesktopWindowControlsSide, DesktopWindowControlsStyle } from "@/lib/desktop";

export type WindowsWindowControlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  style: DesktopWindowControlsStyle;
  props: {
    visible: boolean;
    position?: DesktopWindowControlsSide;
    isMaximized?: boolean;
  };
};

export const windowsWindowControlsStates: readonly WindowsWindowControlsState[] = [
  { id: "windows-window-controls-base", width: 320, direction: "ltr", style: "classic", props: { visible: true } },
  { id: "windows-window-controls-left", width: 320, direction: "ltr", style: "classic", props: { visible: true, position: "left" } },
  { id: "windows-window-controls-maximized", width: 320, direction: "ltr", style: "classic", props: { visible: true, isMaximized: true } },
  { id: "windows-window-controls-narrow", width: 140, direction: "ltr", style: "classic", props: { visible: true, position: "right" } },
  { id: "windows-window-controls-rtl", width: 320, direction: "rtl", style: "classic", props: { visible: true, position: "left", isMaximized: true } },
  { id: "windows-window-controls-hidden", width: 320, direction: "ltr", style: "classic", props: { visible: false } },
  { id: "windows-window-controls-traffic", width: 320, direction: "ltr", style: "traffic-lights", props: { visible: true } },
  { id: "windows-window-controls-traffic-left", width: 320, direction: "ltr", style: "traffic-lights", props: { visible: true, position: "left" } },
  { id: "windows-window-controls-traffic-rtl", width: 96, direction: "rtl", style: "traffic-lights", props: { visible: true, position: "right", isMaximized: true } },
  { id: "windows-window-controls-traffic-left-maximized", width: 96, direction: "rtl", style: "traffic-lights", props: { visible: true, position: "left", isMaximized: true } },
];
