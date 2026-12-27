import { platform } from "nsh";
import { BrowserNative } from "openchamber-native";

// Release gate for every NSH Browser entry point; the proof each target needs is in
// `src/app/browser/ISOLATION-AUDIT.md`.
export const browserPreviewAvailable: boolean = platform.os === "web"
  || (platform.os === "macos" && BrowserNative.engineDrafts());

export const browserOpensForAgents: boolean = platform.os === "web";

export const browserSurfaceOffered: boolean = browserPreviewAvailable || platform.os !== "macos";
