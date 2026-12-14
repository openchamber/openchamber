export type MobileInstancesSurfaceState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const mobileInstancesSurfaceLocale = "de";
export const mobileInstancesSurfaceHeight = 420;

export const mobileInstancesSurfaceStates: readonly MobileInstancesSurfaceState[] = [
  { id: "mobile-instances-surface-empty", width: 390, direction: "ltr" },
  { id: "mobile-instances-surface-narrow", width: 220, direction: "ltr" },
  { id: "mobile-instances-surface-rtl", width: 390, direction: "rtl" },
];
