import { platform, signal, untracked, windowSize } from "nsh";

import { appPage } from "./page";

export type WindowOverlay = { left: number; right: number; height: number };

export type ControlsOverlay = {
  readonly visible: boolean;
  getTitlebarAreaRect(): { x: number; width: number; height: number };
  addEventListener(type: "geometrychange", listener: () => void): void;
};

export function overlayInsets(overlay: Pick<ControlsOverlay, "visible" | "getTitlebarAreaRect">, windowWidth: number): WindowOverlay | null {
  if (!overlay.visible) return null;
  const { x, width, height } = overlay.getTitlebarAreaRect();
  return { left: Math.max(0, Math.round(x)), right: Math.max(0, Math.round(windowWidth - x - width)), height: Math.max(0, Math.round(height)) };
}

function followOverlay(): () => WindowOverlay | null {
  const controls = platform.os === "web" ? appPage().navigator.windowControlsOverlay : undefined;
  if (!controls) return () => null;
  const changes = signal(0);
  controls.addEventListener("geometrychange", () => changes.set(untracked(changes) + 1));
  return () => {
    changes();
    return overlayInsets(controls, windowSize().width);
  };
}

export const windowOverlay = followOverlay();
