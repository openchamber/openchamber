import type { WindowAttributes } from "nsh/desktop";

import type { DesktopWindowControlsSide } from "@/lib/desktop";

import { getInlineStartSide } from "../lib/i18n/runtime";
import type { LayoutDirection } from "../lib/i18n";

export type TitleBarChrome = "mac" | "frameless" | "system" | "none";

export type TitleBarInput = {
  chrome: TitleBarChrome;
  macosMajor: number;
  lightsShown: boolean;
  direction: LayoutDirection;
  controlsSide: DesktopWindowControlsSide;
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

const headerHeight = (chrome: TitleBarChrome, macosMajor: number) => {
  if (chrome === "none") return 40;
  if (chrome !== "mac") return 48;
  return macosMajor <= 15 ? 56 : 44;
};

export function titleBarLayout(input: TitleBarInput): TitleBarLayout {
  const rtl = input.direction === "rtl";
  const macLights = input.chrome === "mac" && input.lightsShown;
  const left = macLights ? 88 : 12;
  const right = 10;
  const controlsAtEnd = input.chrome === "frameless" && input.controlsSide !== getInlineStartSide(input.direction) ? input.controlsSide : null;
  const followsInset = macLights || input.chrome === "frameless" || input.chrome === "none";
  return {
    height: headerHeight(input.chrome, input.macosMajor),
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
