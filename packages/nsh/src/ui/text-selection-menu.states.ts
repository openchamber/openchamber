import type { GuestActionContribution } from "@openchamber/sdk";
import type { GuestActionEntry } from "@/lib/guests/actions";
import type { InstalledGuest } from "@/lib/guests/types";

import type { TextSelectionRect } from "./text-selection-menu";

export type TextSelectionMenuState = {
  id: string;
  direction: "ltr" | "rtl";
  width: number;
  mobile: boolean;
  sessionId: string | null;
  canReadAloud: boolean;
  reading: boolean;
  vscode: boolean;
  actions: boolean;
  rect: TextSelectionRect;
  locale?: "de";
};

export const TEXT_SELECTION_FRAME_HEIGHT = 420;
export const TEXT_SELECTION_DIRECTORY = "/work/app";
export const TEXT_SELECTION_MESSAGE_ID = "msg_selection_1";
export const TEXT_SELECTION_TEXT = "Checking the source before the answer";

const RECT: TextSelectionRect = { left: 240, top: 220, width: 220, height: 18 };

const DESKTOP: TextSelectionMenuState = {
  id: "text-selection-menu-desktop",
  direction: "ltr",
  width: 720,
  mobile: false,
  sessionId: null,
  canReadAloud: false,
  reading: false,
  vscode: false,
  actions: false,
  rect: RECT,
};

const SESSION: TextSelectionMenuState = {
  ...DESKTOP,
  id: "text-selection-menu-desktop-session",
  sessionId: "ses_selection_1",
  canReadAloud: true,
};

const MOBILE: TextSelectionMenuState = {
  ...SESSION,
  id: "text-selection-menu-mobile",
  width: 420,
  mobile: true,
};

export const textSelectionMenuStates: readonly TextSelectionMenuState[] = [
  DESKTOP,
  SESSION,
  { ...SESSION, id: "text-selection-menu-desktop-reading", reading: true },
  { ...SESSION, id: "text-selection-menu-desktop-vscode", vscode: true },
  { ...SESSION, id: "text-selection-menu-desktop-actions", actions: true },
  { ...SESSION, id: "text-selection-menu-desktop-below", rect: { left: 240, top: 12, width: 220, height: 18 } },
  { ...SESSION, id: "text-selection-menu-desktop-edge", rect: { left: 4, top: 220, width: 60, height: 18 } },
  { ...SESSION, id: "text-selection-menu-desktop-rtl", direction: "rtl" },
  { ...SESSION, id: "text-selection-menu-desktop-translated", actions: true, locale: "de" },
  MOBILE,
  { ...MOBILE, id: "text-selection-menu-mobile-no-session", sessionId: null, canReadAloud: false },
  { ...MOBILE, id: "text-selection-menu-mobile-reading", reading: true },
  { ...MOBILE, id: "text-selection-menu-mobile-narrow", width: 320, actions: true, locale: "de" },
  { ...MOBILE, id: "text-selection-menu-mobile-rtl", direction: "rtl" },
];

export const textSelectionStateOf = (id: string | null | undefined): TextSelectionMenuState => (
  textSelectionMenuStates.find((state) => state.id === id) ?? DESKTOP
);

const actionContributions: GuestActionContribution[] = [
  { id: "summarize", label: "Summarize in Linear", where: "selection", mode: "background", display: "label" },
  { id: "pin", label: "Pin quote", icon: "pushpin", where: "selection", mode: "background", display: "icon" },
  { id: "translate", label: "Translate", icon: "terminal", where: "selection", mode: "background", display: "both" },
];

export const textSelectionGuest: InstalledGuest = {
  id: "fixture-guest",
  name: "Fixture Tools",
  icon: "terminal",
  backgroundEntry: "fixture.js",
  capabilities: { requested: [], granted: [] },
  actions: actionContributions,
};

export const textSelectionActions: readonly GuestActionEntry[] = actionContributions.map((action) => ({
  guest: textSelectionGuest,
  action,
  icon: action.icon === "pushpin" ? "pushpin" : "terminal",
}));
