import { computed, effect } from "nsh";
import { InterfaceTheme } from "openchamber-native";

import { UI_FONT_WEIGHT_VALUES, type UiFontWeight } from "@/lib/fontOptions";
import { useUIStore } from "@/stores/useUIStore";

import { touchType } from "../host/touch-type";
import { select } from "../state/bind";
import { currentTheme, setChatTextScale, setRootSize, type GroupText, type InterfaceSizes, type TailwindTheme } from "../ui/root-size";

const ROOT_FONT_SIZE = 16;
const SNAPPED_LINES = [
  { line: 17, text: 12, ratio: 1.45 },
  { line: 18, text: 12.5, ratio: 1.45 },
  { line: 20, text: 13.5, ratio: 1.45 },
  { line: 23, text: 16, ratio: 1.45 },
  { line: 26, text: 16, ratio: 1.625 },
];
const CHAT_TEXT = [12, 12.5, 13.5, 14];
const CHAT_LINES = [
  ...SNAPPED_LINES.filter(({ line }) => line < 23),
  { line: 23, text: 14, ratio: 1.625 },
];
const COMPOSER_LINE = 21;
const RADIUS_IN_REM = { sm: 0.25, md: 0.4375, lg: 0.5625, xl: 0.75, "2xl": 1 };

function chatText(interfaceScale: number, chatScale: number): GroupText {
  const scale = interfaceScale * chatScale;
  return {
    text: Object.fromEntries(CHAT_TEXT.map((size) => [size, size * scale])),
    leading: {
      ...Object.fromEntries(CHAT_LINES.map(({ line, text, ratio }) => [line, Math.round(text * scale * ratio)])),
      [COMPOSER_LINE]: COMPOSER_LINE * scale,
    },
  };
}

export function interfaceTheme(fontSize: number, weight: UiFontWeight, chatFontSize = 100): TailwindTheme | null {
  const sizes = interfaceSizes(fontSize, weight);
  return chatFontSize === 100 ? sizes : { ...sizes, groupText: { "chat-text": chatText(fontSize / 100, chatFontSize / 100) } };
}

function interfaceSizes(fontSize: number, weight: UiFontWeight): InterfaceSizes | null {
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
  const chatFontSize = select(useUIStore, (state) => state.chatFontSize);
  const chatSize = computed(() => touchType() ? 100 : chatFontSize());
  effect(() => {
    const theme = interfaceTheme(fontSize(), weight(), chatSize());
    InterfaceTheme.set(theme, chatSize() / 100);
    currentTheme.set(interfaceSizes(fontSize(), weight()));
    setRootSize(theme?.rem ?? ROOT_FONT_SIZE);
    setChatTextScale(chatSize() / 100);
  });
}
