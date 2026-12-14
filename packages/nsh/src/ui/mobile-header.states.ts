import type { Session } from "@/lib/opencode/model";

export const MOBILE_HEADER_SESSION = "ses_header";
export const MOBILE_HEADER_DIRECTORY = "/work/mobile-header";
export const MOBILE_HEADER_GLOBAL_TITLE = "  Cached header title  ";
export const MOBILE_HEADER_RUN_KEY = "unavailable-run";

export type MobileHeaderVariant = "" | "draft" | "changes" | "run";

export const mobileHeaderVariantOf = (value: string | null | undefined): MobileHeaderVariant =>
  value === "draft" || value === "changes" || value === "run" ? value : "";

export type MobileHeaderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  liveTitle: string | null;
  compactTitle?: boolean;
};

export const mobileHeaderStates: readonly MobileHeaderState[] = [
  { id: "mobile-header-named", width: 390, direction: "ltr", liveTitle: "  Fix the sidebar sync  " },
  { id: "mobile-header-long", width: 390, direction: "ltr", liveTitle: "Перенести композер на нативну оболонку й перевірити кожен стан на телефоні" },
  { id: "mobile-header-blank", width: 390, direction: "ltr", liveTitle: "   " },
  { id: "mobile-header-missing", width: 390, direction: "ltr", liveTitle: null },
  { id: "mobile-header-compact", width: 768, direction: "ltr", liveTitle: "Tablet session", compactTitle: true },
  { id: "mobile-header-narrow", width: 280, direction: "ltr", liveTitle: "A session title that cannot fit a narrow phone header" },
  { id: "mobile-header-rtl", width: 390, direction: "rtl", liveTitle: "إصلاح مزامنة الشريط الجانبي" },
];

export const mobileHeaderLiveTitle = (title: string | null) => (title === null ? null : title.trim());

export const mobileHeaderSession = (title: string): Session => ({
  id: MOBILE_HEADER_SESSION,
  projectID: "project",
  directory: MOBILE_HEADER_DIRECTORY,
  title,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
