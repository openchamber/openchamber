import { platform } from "nsh";
import { titleBar, windowState } from "nsh/desktop";
import type { WindowAttributes } from "nsh/desktop";
import { Data } from "openchamber-native";

import type { DesktopWindowControlsSide } from "@/lib/desktop";
import { useUIStore } from "@/stores/useUIStore";

import { direction } from "../lib/i18n";
import { track } from "../state/bind";
import { dialogOpen } from "../ui/dialog/open-dialogs";
import { menuOpen } from "../ui/dropdown-menu/menu-window-dismiss";
import { rem } from "../ui/root-size";
import { macWindowTitleBar, macosMajorOf, titleBarLayout } from "./title-bar-layout";
import type { TitleBarChrome, TitleBarLayout } from "./title-bar-layout";
import { desktopWindowsAvailable as desktopAvailable } from "./desktop-windows";

const macosMajor = macosMajorOf(platform.version);
const linuxNativeFrame = desktopAvailable && platform.os === "linux" && Data.localLinuxNativeFrame();

export function titleBarChrome(): TitleBarChrome {
  if (!desktopAvailable) return "none";
  if (platform.os === "macos") return "mac";
  return linuxNativeFrame ? "system" : "frameless";
}

export const windowTitleBar = (): WindowAttributes["titleBar"] =>
  titleBarChrome() === "mac" ? macWindowTitleBar(macosMajor) : { style: "default" };

export const windowFrame = (): WindowAttributes["frame"] => (titleBarChrome() === "frameless" ? "none" : "default");

export const windowControlsSide = (): DesktopWindowControlsSide =>
  track(useUIStore).desktopWindowControlsPosition === "left" ? "left" : "right";

export function currentTitleBar(): TitleBarLayout {
  const fullScreen = windowState()?.mode === "fullScreen";
  return titleBarLayout({
    chrome: titleBarChrome(),
    macosMajor,
    lightsShown: !fullScreen || titleBar().left > 0,
    direction: direction(),
    controlsSide: windowControlsSide(),
    scale: rem(1) / 16,
  });
}

export const windowDragEnabled = (): boolean => desktopAvailable && !dialogOpen() && !menuOpen();

export const needsResizeEdges = (): boolean =>
  platform.os === "linux" && titleBarChrome() === "frameless" && windowState()?.mode === "normal";
