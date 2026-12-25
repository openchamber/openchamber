import { platform } from "nsh";

// Release gate for every NSH Browser entry point. Engine availability, a
// partition name, and platform identity do not establish preview isolation.
export const browserPreviewAvailable: boolean = false;

export const browserSurfaceOffered: boolean = browserPreviewAvailable || platform.os !== "macos";
