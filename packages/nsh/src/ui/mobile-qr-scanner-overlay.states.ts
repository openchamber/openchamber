export const mobileQrScannerFixtureSize = { width: 1244, height: 632 };

export const mobileQrScannerOverlayStates = [
  { id: "mobile-qr-scanner-overlay-base", mode: "scanner", left: 16, top: 16, width: 360, height: 600, direction: "ltr" },
  { id: "mobile-qr-scanner-overlay-narrow", mode: "scanner", left: 388, top: 16, width: 248, height: 600, direction: "ltr" },
  { id: "mobile-qr-scanner-overlay-rtl", mode: "scanner", left: 648, top: 16, width: 360, height: 600, direction: "rtl" },
  { id: "mobile-qr-scanner-overlay-native", mode: "native", left: 1020, top: 16, width: 208, height: 294, direction: "ltr" },
  { id: "mobile-qr-scanner-overlay-loading", mode: "loading", left: 1020, top: 322, width: 208, height: 294, direction: "ltr" },
] as const;
