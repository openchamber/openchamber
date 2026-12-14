import type React from "react";
import type { WebViewRef } from "nsh";

// React annotates the HTML preview through its iframe: a bridge posted into the
// frame (`createPreviewFrameHost`), the frame's on-screen rectangle from the DOM
// (`getBoundingClientRect`, `getComputedStyle` of its clipping parents) and an
// Electron page capture (`desktop_capture_page_rect`). NSH shows the preview in a
// native WebView and has none of these, so annotation is not offered here:
// `available` is false, `isAnnotating` stays false and `toggle` does nothing.
// A consumer hides its annotate control on `available`, rather than showing one
// that cannot start.
export type HtmlPreviewAnnotation = {
  readonly isAnnotating: boolean;
  readonly toggle: () => void;
  readonly available: boolean;
};

const UNAVAILABLE: HtmlPreviewAnnotation = Object.freeze({
  isAnnotating: false,
  toggle: () => {},
  available: false,
});

export const useHtmlPreviewAnnotation = (_options: {
  frameRef: React.RefObject<WebViewRef | null>;
  directory: string;
  pageKey: string;
  filePath?: string;
}): HtmlPreviewAnnotation => UNAVAILABLE;
