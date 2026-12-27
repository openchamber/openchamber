import { effect, platform } from "nsh";

import { applyMobileKeyboardMode } from "@/lib/mobileKeyboardMode";
import type { MobileKeyboardMode } from "@/lib/mobileKeyboardMode";
import { useUIStore } from "@/stores/useUIStore";

import { appPage } from "../host/page";
import { select } from "../state/bind";

const RESIZE_CONTENT = "interactive-widget=resizes-content";

export function viewportContent(current: string, mode: MobileKeyboardMode): string {
  const kept = current.split(",").map((part) => part.trim()).filter((part) => part && !part.startsWith("interactive-widget="));
  return (mode === "resize-content" ? [...kept, RESIZE_CONTENT] : kept).join(", ");
}

export function followMobileKeyboardMode(): void {
  if (platform.os !== "web") return;
  const mode = select(useUIStore, (state) => state.mobileKeyboardMode);
  effect(() => {
    const viewport = appPage().document.querySelector('meta[name="viewport"]');
    viewport?.setAttribute("content", viewportContent(viewport.getAttribute("content") ?? "", applyMobileKeyboardMode(mode())));
  });
}
