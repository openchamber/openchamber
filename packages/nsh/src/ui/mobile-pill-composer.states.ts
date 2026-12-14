export type MobilePillComposerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  message: string;
  sessionId: string | null;
  newSessionDraftOpen: boolean;
  canAbort: boolean;
  canQueueFollowUp?: boolean;
  rows?: boolean;
};

export const MOBILE_PILL_PARAMS = { followUp: "followUp", offline: "offline" } as const;

export const MOBILE_PILL_CLASSES = {
  react: {
    footerIconButtonClass: "flex cursor-pointer items-center justify-center text-foreground transition-none outline-none focus:outline-none flex-shrink-0 disabled:cursor-not-allowed h-8 w-8",
    iconSizeClass: "h-[18px] w-[18px]",
    sendIconSizeClass: "h-4 w-4",
    stopIconSizeClass: "h-4 w-4",
  },
  nsh: {
    footerIconButtonClass: "shrink-0 items-center justify-center text-foreground size-8",
    iconSizeClass: "size-[18px]",
    sendIconSizeClass: "size-4",
    stopIconSizeClass: "size-4",
  },
};

const LONG = "A draft that runs long enough to be cut off at the end of the pill on a narrow phone screen";

export const mobilePillComposerStates: readonly MobilePillComposerState[] = [
  { id: "mobile-pill-composer-empty", width: 390, direction: "ltr", message: "", sessionId: "session-1", newSessionDraftOpen: false, canAbort: false },
  { id: "mobile-pill-composer-no-session", width: 390, direction: "ltr", message: "", sessionId: null, newSessionDraftOpen: false, canAbort: false },
  { id: "mobile-pill-composer-draft", width: 390, direction: "ltr", message: "Draft message", sessionId: "session-1", newSessionDraftOpen: false, canAbort: false },
  { id: "mobile-pill-composer-new-session", width: 390, direction: "ltr", message: "Draft message", sessionId: null, newSessionDraftOpen: true, canAbort: false },
  { id: "mobile-pill-composer-running-draft", width: 390, direction: "ltr", message: "Draft message", sessionId: "session-1", newSessionDraftOpen: false, canAbort: true },
  { id: "mobile-pill-composer-running-no-queue", width: 390, direction: "ltr", message: "Draft message", sessionId: "session-1", newSessionDraftOpen: false, canAbort: true, canQueueFollowUp: false },
  { id: "mobile-pill-composer-running-empty", width: 390, direction: "ltr", message: "", sessionId: "session-1", newSessionDraftOpen: false, canAbort: true },
  { id: "mobile-pill-composer-rows", width: 390, direction: "ltr", message: "Draft message", sessionId: "session-1", newSessionDraftOpen: false, canAbort: false, rows: true },
  { id: "mobile-pill-composer-long", width: 320, direction: "ltr", message: LONG, sessionId: "session-1", newSessionDraftOpen: false, canAbort: false },
  { id: "mobile-pill-composer-rtl", width: 390, direction: "rtl", message: "مسودة رسالة", sessionId: "session-1", newSessionDraftOpen: false, canAbort: true },
];
