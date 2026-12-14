import type { RowGuestMark } from "@/lib/guests/marks";

export type MobileGuestMarksState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  marks: readonly RowGuestMark[];
  phonePanelGuestIds?: readonly string[];
  workspaceAvailable?: boolean;
};

const mark = (guestId: string, fields: Partial<RowGuestMark>): RowGuestMark => ({
  guestId,
  guestName: "Linear",
  order: 0,
  icon: "checkbox-circle",
  tone: "neutral",
  text: "In review",
  panel: true,
  url: null,
  ...fields,
});

const linear = mark("linear", { tone: "info", text: "ENG-1842 en cours", url: "https://linear.app/example/issue/ENG-1842" });
const sentry = mark("sentry", { guestName: "Sentry", icon: "error-warning", tone: "error", text: "3 nouvelles erreurs depuis le dernier déploiement de la branche principale", panel: false, url: "https://sentry.io/example" });
const ci = mark("ci", { guestName: "CI", icon: "check", tone: "success", text: "Tests réussis", panel: false });

export const mobileGuestMarksStates: readonly MobileGuestMarksState[] = [
  { id: "mobile-guest-marks", width: 320, direction: "ltr", marks: [linear, sentry, ci], phonePanelGuestIds: ["linear", "sentry"], workspaceAvailable: true },
  { id: "mobile-guest-marks-one", width: 320, direction: "ltr", marks: [ci] },
  { id: "mobile-guest-marks-empty", width: 320, direction: "ltr", marks: [] },
  { id: "mobile-guest-marks-rtl", width: 320, direction: "rtl", marks: [{ ...linear, guestName: "المهام", text: "قيد المراجعة" }, sentry] },
  { id: "mobile-guest-marks-narrow", width: 160, direction: "ltr", marks: [linear, sentry] },
  { id: "mobile-guest-marks-unavailable", width: 320, direction: "ltr", marks: [linear], phonePanelGuestIds: ["linear"] },
  { id: "mobile-guest-marks-desktop-panel", width: 320, direction: "ltr", marks: [mark("desktop", { guestName: "Desktop", icon: "apps", tone: "warning" })] },
];
