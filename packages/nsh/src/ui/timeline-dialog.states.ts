import type { TimelinePrompt } from "./timeline-dialog";

type Message = {
  id: string;
  created: number;
  text: string | null;
};

const firstDay = new Date(2026, 0, 5, 10, 4).getTime();
const nextDay = new Date(2026, 0, 7, 14, 21).getTime();
const history: readonly Message[] = [
  { id: "first", created: firstDay, text: "Review the release notes" },
  { id: "second", created: firstDay + 60_000, text: "Review the layout of the new panel and check how the action labels fit beside a conversation title that is much longer than usual." },
  { id: "third", created: nextDay, text: "Summarize the changes" },
];
const previousPage: readonly Message[] = Array.from({ length: 14 }, (_, index) => ({
  id: `older-${index}`,
  created: firstDay + (index - 20) * 60_000,
  text: `Earlier prompt ${index + 1}`,
}));

export type TimelineDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    open: boolean;
    canLoadEarlier?: boolean;
    isLoadingEarlier?: boolean;
    deviceInfo?: { isMobile: boolean; isTablet: boolean };
  };
  messages: readonly Message[];
  noSession?: boolean;
  navigationFails?: boolean;
  actionResult?: "pending" | "failure";
};

const desktop = { width: 1280, direction: "ltr", locale: "en" } as const;
const open = { open: true };

export const timelineDialogStates: readonly TimelineDialogState[] = [
  { ...desktop, id: "timeline-dialog-open", props: open, messages: history },
  { ...desktop, id: "timeline-dialog-closed", props: { open: false }, messages: history },
  { ...desktop, id: "timeline-dialog-no-session", props: open, messages: history, noSession: true },
  { ...desktop, id: "timeline-dialog-empty", props: open, messages: [] },
  { ...desktop, id: "timeline-dialog-no-text", props: open, messages: [{ id: "file", created: firstDay, text: null }] },
  { ...desktop, id: "timeline-dialog-load", props: { ...open, canLoadEarlier: true }, messages: history },
  { ...desktop, id: "timeline-dialog-loading", props: { ...open, canLoadEarlier: true, isLoadingEarlier: true }, messages: history },
  { ...desktop, id: "timeline-dialog-overflow", props: open, messages: [...previousPage, ...history] },
  { ...desktop, id: "timeline-dialog-navigation-fails", props: open, messages: history, navigationFails: true },
  { ...desktop, id: "timeline-dialog-action-fails", props: open, messages: history, actionResult: "failure" },
  { ...desktop, id: "timeline-dialog-fork-pending", props: open, messages: history, actionResult: "pending" },
  { ...desktop, id: "timeline-dialog-narrow", width: 390, props: { ...open, deviceInfo: { isMobile: true, isTablet: false } }, messages: history },
  { ...desktop, id: "timeline-dialog-tablet", width: 900, props: { ...open, deviceInfo: { isMobile: false, isTablet: true } }, messages: history },
  { ...desktop, id: "timeline-dialog-rtl", direction: "rtl", locale: "ar", props: open, messages: [
    { id: "first", created: firstDay, text: "راجع ملاحظات الإصدار وتحقق من طريقة عرض العناوين الطويلة في المخطط الزمني للمحادثة عند فتحه على شاشة صغيرة." },
    history[2],
  ] },
];

export const timelineFixtureDirectory = "/timeline-fixture";
export const timelineFixtureSession = "timeline-session";
export const timelineFixtureHeight = 800;
export const timelineEarlierMessages = previousPage;

export const timelineDialogState = (id: string | undefined) =>
  timelineDialogStates.find((state) => state.id === id) ?? timelineDialogStates[0];

export function timelineFixturePrompt(message: Message): TimelinePrompt {
  const fullText = message.text ?? "";
  const preview = fullText.length > 80 ? `${fullText.slice(0, 80)}…` : fullText;
  return { id: message.id, created: message.created, fullText, preview };
}
