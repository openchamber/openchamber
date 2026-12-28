import type { WindowAttributes } from "nsh/desktop";

import type { DesktopWindowControlsSide } from "@/lib/desktop";

import { getInlineStartSide } from "../lib/i18n/runtime";
import type { LayoutDirection } from "../lib/i18n";
import type { WindowOverlay } from "./window-overlay";

export type TitleBarChrome = "mac" | "frameless" | "system" | "none";

export type StartScreen = "starting" | "looking" | "connected" | "recovery" | "chooser";

export const dragsByWholeBody = (screen: StartScreen): boolean => screen === "chooser";

export type TitleBarInput = {
  chrome: TitleBarChrome;
  macosMajor: number;
  lightsShown: boolean;
  direction: LayoutDirection;
  controlsSide: DesktopWindowControlsSide;
  scale?: number;
  overlay?: WindowOverlay | null;
  installedOnTablet?: boolean;
};

export type TitleBarLayout = {
  height: number;
  startInset: number;
  endInset: number;
  headerEnd: number;
  controlsAtEnd: DesktopWindowControlsSide | null;
};

export function macosMajorOf(version: string): number {
  const [major, minor] = version.split(".").map((part) => Number.parseInt(part, 10) || 0);
  return (major === 10 ? minor : major) ?? 0;
}

const headerHeight = (chrome: TitleBarChrome, macosMajor: number, scale = 1) => {
  if (chrome === "none") return 40 * scale;
  if (chrome !== "mac") return 48 * scale;
  return Math.max(40 * scale, macosMajor <= 15 ? 56 : 44);
};

export function titleBarLayout(input: TitleBarInput): TitleBarLayout {
  const rtl = input.direction === "rtl";
  const macLights = input.chrome === "mac" && input.lightsShown;
  const scale = input.scale ?? 1;
  const least = input.installedOnTablet ? 88 * scale : 0;
  const left = macLights ? 88 : Math.max(12 * scale + (input.overlay?.left ?? 0), least);
  const right = 10 * scale + (input.overlay?.right ?? 0);
  const controlsAtEnd = input.chrome === "frameless" && input.controlsSide !== getInlineStartSide(input.direction) ? input.controlsSide : null;
  const followsInset = macLights || input.chrome === "frameless" || input.chrome === "none";
  return {
    height: Math.max(headerHeight(input.chrome, input.macosMajor, scale), input.overlay?.height ?? 0),
    startInset: rtl ? right : left,
    endInset: rtl ? left : right,
    headerEnd: controlsAtEnd ? 0 : rtl && followsInset ? left : right,
    controlsAtEnd,
  };
}

export function macWindowTitleBar(macosMajor: number): WindowAttributes["titleBar"] {
  return {
    style: "hidden",
    height: headerHeight("mac", macosMajor),
    controlsOffset: macosMajor >= 26 ? { x: 14, y: 15 } : { x: 16, y: 17 },
  };
}
