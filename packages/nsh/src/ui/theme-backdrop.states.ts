import type { ThemeBackground } from "@/types/theme";

export type ThemeBackdropState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  background?: Omit<ThemeBackground, "image"> & { picture?: true };
};

export const themeBackdropFrameHeight = 72;
export const themeBackdropPictureSize = { width: 96, height: 48 };

export const themeBackdropStates: readonly ThemeBackdropState[] = [
  { id: "theme-backdrop-base", width: 320, direction: "ltr" },
  { id: "theme-backdrop-narrow", width: 160, direction: "ltr" },
  { id: "theme-backdrop-rtl", width: 320, direction: "rtl" },
  { id: "theme-backdrop-dim", width: 320, direction: "ltr", background: { dim: 0.4 } },
  { id: "theme-backdrop-zero-dim", width: 320, direction: "ltr", background: { dim: 0.004, dimColor: "#101820" } },
  {
    id: "theme-backdrop-cover",
    width: 320,
    direction: "ltr",
    background: { picture: true, dim: 0.25, dimColor: "#101820", pattern: { kind: "dots", color: "#ffffff80", size: 16 } },
  },
  { id: "theme-backdrop-contain", width: 160, direction: "ltr", background: { picture: true, fit: "contain", position: "bottom-right" } },
  { id: "theme-backdrop-top", width: 320, direction: "ltr", background: { picture: true, fit: "cover", position: "top" } },
  { id: "theme-backdrop-tile", width: 320, direction: "rtl", background: { picture: true, fit: "tile", position: "top-left" } },
  { id: "theme-backdrop-grid", width: 320, direction: "rtl", background: { dim: 0.5, pattern: { kind: "grid", color: "#ffffff40" } } },
];
