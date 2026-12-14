import type { ThinkingLevelMenuProps } from "./thinking-level-menu";

export type ThinkingLevelMenuState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  disabled?: boolean;
  tooltip?: boolean;
  defaultOpen?: boolean;
  props: Pick<ThinkingLevelMenuProps, "variants" | "value" | "triggerIsButton" | "contentProps" | "keyHints">;
};

const variants = ["low", "high", " 2.5 "];

export const thinkingLevelMenuStates: readonly ThinkingLevelMenuState[] = [
  { id: "thinking-level-menu-base", width: 320, direction: "ltr", props: { variants, value: undefined } },
  {
    id: "thinking-level-menu-composer",
    width: 320,
    direction: "ltr",
    tooltip: true,
    props: { variants, value: "high", triggerIsButton: false, contentProps: { side: "top", align: "end" }, keyHints: { shortcut: "Ctrl+T" } },
  },
  { id: "thinking-level-menu-disabled", width: 320, direction: "ltr", disabled: true, props: { variants, value: "low" } },
  {
    id: "thinking-level-menu-narrow",
    width: 160,
    direction: "ltr",
    defaultOpen: true,
    props: { variants: ["maximum reasoning for long-running multi-step investigations"], value: "unknown", keyHints: {} },
  },
  {
    id: "thinking-level-menu-rtl",
    width: 320,
    direction: "rtl",
    locale: "ar",
    defaultOpen: true,
    props: { variants: ["استدلال معمّق للمسائل الطويلة", "high"], value: "high", keyHints: { shortcut: "Ctrl+T" } },
  },
  {
    id: "thinking-level-menu-empty",
    width: 320,
    direction: "ltr",
    defaultOpen: true,
    props: { variants: [], value: undefined, contentProps: { portalToBody: true } },
  },
];

export const THINKING_LEVEL_MENU_OVERVIEW_OPEN = "thinking-level-menu-empty";
export const THINKING_LEVEL_MENU_FRAME_STYLE = { gap: 12, paddingInline: 16, paddingBlock: 176 };
export const THINKING_LEVEL_MENU_TRIGGER_CLASS =
  "flex h-7 items-center justify-center whitespace-nowrap rounded-[7px] px-2.5 text-[12.5px] leading-[18px] font-medium";
