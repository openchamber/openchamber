export const APPEARANCE_UNIT = "command-palette-appearance";

export const appearanceCommandIds = ["cycle-theme", "toggle-reasoning-traces"] as const;

type AppearanceState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  autoFocus?: true;
  closed?: true;
};

export const appearanceStates: readonly AppearanceState[] = [
  { id: `${APPEARANCE_UNIT}-base`, width: 360, direction: "ltr", locale: "en", autoFocus: true },
  { id: `${APPEARANCE_UNIT}-narrow`, width: 240, direction: "ltr", locale: "en" },
  { id: `${APPEARANCE_UNIT}-rtl`, width: 360, direction: "rtl", locale: "ar" },
  { id: `${APPEARANCE_UNIT}-closed`, width: 360, direction: "ltr", locale: "en", closed: true },
];

export const appearanceFrameHeight = 108;
