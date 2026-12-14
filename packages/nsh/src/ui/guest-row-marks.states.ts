import type { RowGuestMark } from "@/lib/guests/marks";

export const guestRowMarksLocale = "fr";

export const panelMark = {
  guestId: "ci",
  guestName: "CI Watch",
  order: 0,
  icon: "checkbox-circle",
  tone: "success",
  text: "Tests réussis",
  panel: true,
  url: null,
} satisfies RowGuestMark;

export const linkMark = {
  guestId: "deploy",
  guestName: "Deploy Log",
  order: 1,
  icon: "external-link",
  tone: "info",
  text: "Aperçu disponible",
  panel: false,
  url: "https://deploy.test/preview",
} satisfies RowGuestMark;

export const staticMark = {
  guestId: "review",
  guestName: "Review Bot",
  order: 2,
  icon: "shield",
  tone: "warning",
  text: "Validation requise",
  panel: false,
  url: null,
} satisfies RowGuestMark;

const longMark: RowGuestMark = {
  ...staticMark,
  guestName: "Build Monitor",
  tone: "error",
  icon: "error-warning",
  text: "Échec du déploiement en production",
};

const rtlMark: RowGuestMark = {
  ...staticMark,
  guestName: "مراقب البناء",
  icon: "arrow-left",
  tone: "neutral",
  text: "فشل الفحص",
};

type GuestRowMarksState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
} & (
  | { kind: "icon"; mark: RowGuestMark; className?: string }
  | { kind: "marks" | "lines"; marks: readonly RowGuestMark[] }
);

export const guestRowMarksStates: readonly GuestRowMarksState[] = [
  { id: "guest-row-marks-actions", kind: "marks", marks: [panelMark, linkMark, staticMark], width: 352, direction: "ltr" },
  { id: "guest-row-marks-static", kind: "marks", marks: [staticMark], width: 352, direction: "ltr" },
  { id: "guest-row-marks-empty", kind: "marks", marks: [], width: 352, direction: "ltr" },
  { id: "guest-row-marks-all-lines", kind: "lines", marks: [panelMark, linkMark, staticMark], width: 352, direction: "ltr" },
  { id: "guest-row-marks-empty-lines", kind: "lines", marks: [], width: 352, direction: "ltr" },
  { id: "guest-row-marks-narrow", kind: "lines", marks: [longMark], width: 168, direction: "ltr" },
  { id: "guest-row-marks-rtl", kind: "lines", marks: [rtlMark], width: 264, direction: "rtl" },
  { id: "guest-row-marks-unknown-icon", kind: "icon", mark: { ...staticMark, icon: "unknown-icon" }, width: 352, direction: "ltr" },
  { id: "guest-row-marks-package-icon", kind: "icon", mark: { ...staticMark, icon: "icons/mark.svg" }, width: 352, direction: "ltr" },
  { id: "guest-row-marks-reserved-icon", kind: "icon", mark: { ...staticMark, icon: "openchamber" }, width: 352, direction: "ltr" },
  { id: "guest-row-marks-icon-class", kind: "icon", mark: panelMark, className: "mt-0.5", width: 352, direction: "ltr" },
];
