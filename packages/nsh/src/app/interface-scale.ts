import { effect } from "nsh";
import { InterfaceTheme } from "openchamber-native";

import { UI_FONT_WEIGHT_VALUES, type UiFontWeight } from "@/lib/fontOptions";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";
import { setRootSize } from "../ui/root-size";

type TailwindTheme = { rem: number; pxText: number; pxLeading: Record<string, number>; radius: Record<string, number>; fontWeight: { normal: number } };

const ROOT_FONT_SIZE = 16;
const SNAPPED_LINES = [
  { line: 17, text: 12, ratio: 1.45 },
  { line: 18, text: 12.5, ratio: 1.45 },
  { line: 20, text: 13.5, ratio: 1.45 },
  { line: 23, text: 16, ratio: 1.45 },
  { line: 26, text: 16, ratio: 1.625 },
];
const RADIUS_IN_REM = { sm: 0.25, md: 0.4375, lg: 0.5625, xl: 0.75, "2xl": 1 };

export function interfaceTheme(fontSize: number, weight: UiFontWeight): TailwindTheme | null {
  const normal = UI_FONT_WEIGHT_VALUES[weight] ?? UI_FONT_WEIGHT_VALUES.regular;
  if (fontSize === 100 && normal === UI_FONT_WEIGHT_VALUES.regular) return null;
  const scale = fontSize / 100;
  const rem = ROOT_FONT_SIZE * scale;
  return {
    rem,
    pxText: scale,
    pxLeading: Object.fromEntries(SNAPPED_LINES.map(({ line, text, ratio }) => [line, Math.round(text * scale * ratio)])),
    radius: Object.fromEntries(Object.entries(RADIUS_IN_REM).map(([name, size]) => [name, size * rem])),
    fontWeight: { normal },
  };
}

export function followInterfaceScale(): void {
  const fontSize = select(useUIStore, (state) => state.fontSize);
  const weight = select(useUIStore, (state) => state.uiFontWeight);
  effect(() => {
    const theme = interfaceTheme(fontSize(), weight());
    InterfaceTheme.set(theme);
    setRootSize(theme?.rem ?? ROOT_FONT_SIZE);
  });
}
