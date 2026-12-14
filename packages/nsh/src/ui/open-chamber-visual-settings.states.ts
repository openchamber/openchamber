import type { VisibleSetting } from "./open-chamber-visual-settings";

type VisualFixtureState = {
  id: string;
  width: number;
  dir: "ltr" | "rtl";
  visibleSettings: VisibleSetting[];
};

export const defaultInstallName = "OpenChamber - AI Coding Assistant";

export const visualSettingStates: VisualFixtureState[] = [
  { id: "visual-density", width: 720, dir: "ltr", visibleSettings: ["fontSize", "terminalFontSize", "editorFontSize", "spacing"] },
  { id: "visual-activity", width: 400, dir: "ltr", visibleSettings: ["animatedActivityIndicators"] },
  { id: "visual-localized", width: 340, dir: "rtl", visibleSettings: ["timeFormat", "weekStart"] },
  { id: "visual-theme", width: 720, dir: "ltr", visibleSettings: ["theme", "scrollbars"] },
  { id: "visual-install", width: 520, dir: "ltr", visibleSettings: ["pwaInstallName", "pwaOrientation", "mobileKeyboardMode"] },
  { id: "visual-mobile", width: 280, dir: "rtl", visibleSettings: ["inputBarOffset", "spacing"] },
  { id: "visual-window", width: 520, dir: "ltr", visibleSettings: ["windowControlsPosition"] },
  { id: "visual-empty", width: 200, dir: "ltr", visibleSettings: [] },
];

export type VisualFixtureRuntime = "web" | "pwa" | "mobile" | "desktop" | "vscode";
