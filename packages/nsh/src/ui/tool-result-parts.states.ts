import type { IconName } from "./icons";

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

const LONG = "a summary that runs long enough to wrap or truncate in a narrow frame of the tool result";
const ARABIC = "تحذير: لم يتم العثور على الجلسة المطلوبة";

export type WarningState = Frame & { props: { text: string | undefined } };

export const toolResultPartsStates: readonly WarningState[] = [
  { id: "tool-result-parts-base", width: 320, direction: "ltr", props: { text: "The session was archived before the answer" } },
  { id: "tool-result-parts-text-long", width: 320, direction: "ltr", props: { text: `The session was archived before the answer, ${LONG}` } },
  { id: "tool-result-parts-text-empty", width: 320, direction: "ltr", props: { text: undefined } },
  { id: "tool-result-parts-narrow", width: 160, direction: "ltr", props: { text: "The session was archived before the answer" } },
  { id: "tool-result-parts-rtl", width: 320, direction: "rtl", props: { text: ARABIC } },
];

export type FieldState = Frame & { props: { label: string; children: string } };

export const toolResultPartsFieldStates: readonly FieldState[] = [
  { id: "tool-result-parts-field-base", width: 320, direction: "ltr", props: { label: "Model", children: "deepseek-v4.1-flash" } },
  { id: "tool-result-parts-field-label-long", width: 320, direction: "ltr", props: { label: "Working directory of the session", children: "openchamber" } },
  { id: "tool-result-parts-field-children-long", width: 340, direction: "ltr", props: { label: "Prompt", children: `Review ${LONG}` } },
  { id: "tool-result-parts-field-narrow", width: 160, direction: "ltr", props: { label: "Model", children: "deepseek-v4.1-flash" } },
  { id: "tool-result-parts-field-rtl", width: 320, direction: "rtl", props: { label: "النموذج", children: "deepseek-v4.1-flash" } },
];

export type QuietActionState = Frame & { props: { label: string; icon?: IconName } };

export const toolResultPartsQuietActionStates: readonly QuietActionState[] = [
  { id: "tool-result-parts-quiet-action-base", width: 320, direction: "ltr", props: { label: "Show the raw answer", icon: "code-box" } },
  { id: "tool-result-parts-quiet-action-no-icon", width: 320, direction: "ltr", props: { label: "Retry" } },
  { id: "tool-result-parts-quiet-action-narrow", width: 160, direction: "ltr", props: { label: "Show the raw answer", icon: "code-box" } },
  { id: "tool-result-parts-quiet-action-rtl", width: 320, direction: "rtl", props: { label: "عرض الإجابة الخام", icon: "code-box" } },
];

export type ActionsState = Frame & {
  props: {
    open?: { label: string; icon: IconName };
    rawToggleLabel?: string;
  };
};

export const toolResultPartsActionsStates: readonly ActionsState[] = [
  { id: "tool-result-parts-actions-base", width: 320, direction: "ltr", props: { open: { label: "Open session", icon: "chat-3" }, rawToggleLabel: "Show the raw answer" } },
  { id: "tool-result-parts-actions-open-only", width: 320, direction: "ltr", props: { open: { label: "Open child session", icon: "chat-3" } } },
  { id: "tool-result-parts-actions-raw-only", width: 320, direction: "ltr", props: { rawToggleLabel: "Show the raw answer" } },
  { id: "tool-result-parts-actions-narrow", width: 160, direction: "ltr", props: { open: { label: "Open", icon: "chat-3" }, rawToggleLabel: "Show the raw answer" } },
  { id: "tool-result-parts-actions-rtl", width: 320, direction: "rtl", props: { open: { label: "فتح الجلسة", icon: "chat-3" }, rawToggleLabel: "عرض الإجابة الخام" } },
];

export type WebLinkRowState = Frame & {
  props: { url: string; icon: IconName; primary: string; secondary?: string };
};

export const toolResultPartsWebLinkRowStates: readonly WebLinkRowState[] = [
  { id: "tool-result-parts-web-link-row-base", width: 320, direction: "ltr", props: { url: "https://example.com/openchamber", icon: "global", primary: "OpenChamber", secondary: "example.com" } },
  { id: "tool-result-parts-web-link-row-no-secondary", width: 320, direction: "ltr", props: { url: "https://example.com/openchamber", icon: "external-link", primary: "OpenChamber" } },
  { id: "tool-result-parts-web-link-row-long", width: 320, direction: "ltr", props: { url: "https://example.com/openchamber/docs/very/long/path", icon: "global", primary: `OpenChamber documentation, ${LONG}`, secondary: "example.com/openchamber/docs/very/long/path" } },
  { id: "tool-result-parts-web-link-row-narrow", width: 160, direction: "ltr", props: { url: "https://example.com/openchamber", icon: "global", primary: "OpenChamber", secondary: "example.com" } },
  { id: "tool-result-parts-web-link-row-rtl", width: 320, direction: "rtl", props: { url: "https://example.com/openchamber", icon: "global", primary: "توثيق OpenChamber", secondary: "example.com" } },
];

export type SessionLinkRowState = Frame & {
  props: {
    sessionId: string;
    directory: string | undefined;
    title: string | undefined;
    secondary?: string;
    child?: boolean;
  };
};

export const toolResultPartsSessionLinkRowStates: readonly SessionLinkRowState[] = [
  { id: "tool-result-parts-session-link-row-base", width: 320, direction: "ltr", props: { sessionId: "ses_1", directory: "/workspace/openchamber", title: "Port the tool result parts", secondary: "Working" } },
  { id: "tool-result-parts-session-link-row-child", width: 320, direction: "ltr", props: { sessionId: "ses_2", directory: "/workspace/openchamber", title: "Review the diff", secondary: "Idle", child: true } },
  { id: "tool-result-parts-session-link-row-untitled", width: 320, direction: "ltr", props: { sessionId: "ses_3", directory: "/workspace/openchamber", title: undefined } },
  { id: "tool-result-parts-session-link-row-disabled", width: 320, direction: "ltr", props: { sessionId: "ses_4", directory: undefined, title: "A session in another project" } },
  { id: "tool-result-parts-session-link-row-long", width: 320, direction: "ltr", props: { sessionId: "ses_5", directory: "/workspace/openchamber", title: `Port the tool result parts, ${LONG}`, secondary: "Waiting for you" } },
  { id: "tool-result-parts-session-link-row-narrow", width: 160, direction: "ltr", props: { sessionId: "ses_1", directory: "/workspace/openchamber", title: "Port the tool result parts", secondary: "Working" } },
  { id: "tool-result-parts-session-link-row-rtl", width: 320, direction: "rtl", props: { sessionId: "ses_1", directory: "/workspace/openchamber", title: "نقل أجزاء نتيجة الأداة", secondary: "يعمل" } },
];

export type ListRowState = Frame & {
  props: { primary: string; secondary?: string; title?: string; icon?: IconName };
};

export const toolResultPartsListRowStates: readonly ListRowState[] = [
  { id: "tool-result-parts-list-row-base", width: 320, direction: "ltr", props: { primary: "packages/nsh/src/ui/button.tsx" } },
  { id: "tool-result-parts-list-row-secondary", width: 320, direction: "ltr", props: { primary: "button.tsx", secondary: "packages/nsh/src/ui", title: "packages/nsh/src/ui/button.tsx" } },
  { id: "tool-result-parts-list-row-icon", width: 320, direction: "ltr", props: { primary: "Review the diff", secondary: "Idle", icon: "robot-2" } },
  { id: "tool-result-parts-list-row-long", width: 420, direction: "ltr", props: { primary: `packages/nsh/src/ui/${LONG}.tsx`, secondary: `packages/nsh/src/ui/${LONG}` } },
  { id: "tool-result-parts-list-row-narrow", width: 160, direction: "ltr", props: { primary: "button.tsx", secondary: "packages/nsh/src/ui" } },
  { id: "tool-result-parts-list-row-rtl", width: 320, direction: "rtl", props: { primary: "مراجعة الفرق", secondary: "خامل", icon: "robot-2" } },
];

export type ListState = Frame & {
  props: { rows: readonly string[]; count: number; more?: number };
};

const ROWS = ["button.tsx", "dialog.tsx", "switch.tsx"];

export const toolResultPartsListStates: readonly ListState[] = [
  { id: "tool-result-parts-list-base", width: 320, direction: "ltr", props: { rows: ROWS, count: 3, more: 7 } },
  { id: "tool-result-parts-list-empty", width: 320, direction: "ltr", props: { rows: [], count: 0, more: 7 } },
  { id: "tool-result-parts-list-more-zero", width: 320, direction: "ltr", props: { rows: ROWS, count: 3, more: 0 } },
  { id: "tool-result-parts-list-no-more", width: 320, direction: "ltr", props: { rows: ROWS, count: 3 } },
  { id: "tool-result-parts-list-narrow", width: 160, direction: "ltr", props: { rows: ROWS, count: 3, more: 7 } },
  { id: "tool-result-parts-list-rtl", width: 320, direction: "rtl", props: { rows: ["زر", "حوار", "مفتاح"], count: 3, more: 7 } },
];

export type SectionState = Frame & {
  props: { label: string; field: { label: string; value: string } };
};

export const toolResultPartsSectionStates: readonly SectionState[] = [
  { id: "tool-result-parts-section-base", width: 320, direction: "ltr", props: { label: "Session", field: { label: "Model", value: "deepseek-v4.1-flash" } } },
  { id: "tool-result-parts-section-label-long", width: 380, direction: "ltr", props: { label: `Session details, ${LONG}`, field: { label: "Model", value: "deepseek-v4.1-flash" } } },
  { id: "tool-result-parts-section-narrow", width: 160, direction: "ltr", props: { label: "Session", field: { label: "Model", value: "deepseek-v4.1-flash" } } },
  { id: "tool-result-parts-section-rtl", width: 320, direction: "rtl", props: { label: "الجلسة", field: { label: "النموذج", value: "deepseek-v4.1-flash" } } },
];
