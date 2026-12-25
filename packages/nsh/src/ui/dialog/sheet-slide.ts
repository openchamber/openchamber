import { platform, reduceMotion } from "nsh";

export function sheetSlides() {
  return platform.os === "web" && !reduceMotion();
}

export function sheetSlideClass(entered: boolean) {
  return `transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${entered ? "" : "translate-y-full"}`;
}

export function sheetBackdropClass(entered: boolean) {
  return `transition-opacity duration-150 ease-out ${entered ? "" : "opacity-0"}`;
}
