export type ConnectionNoticeHostState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  chatWidth?: "wider";
  paddingScale?: number;
  message?: "short" | "long" | "translated";
  emptyChildren?: true;
  editor?: true;
};

export const connectionNoticeEditor = "connection-notice-host-empty";
export const connectionNoticeRtlText = "يمكنك متابعة القراءة والكتابة. تحقق من أن الخادم يعمل ويمكن الوصول إليه من هنا.";

export function connectionNoticeForDraft(draft: string) {
  if (draft.length === 5) return "server";
  if (draft.length === 4) return "opencode";
  return null;
}

export const connectionNoticeHostStates: readonly ConnectionNoticeHostState[] = [
  { id: "connection-notice-host-base", width: 1080, direction: "ltr", message: "short" },
  { id: "connection-notice-host-wider", width: 1080, direction: "ltr", chatWidth: "wider", message: "long" },
  { id: "connection-notice-host-narrow", width: 272, direction: "ltr", paddingScale: 0.75, message: "short" },
  { id: "connection-notice-host-rtl", width: 728, direction: "rtl", message: "translated" },
  { id: "connection-notice-host-empty-children", width: 420, direction: "ltr", emptyChildren: true },
  { id: connectionNoticeEditor, width: 420, direction: "ltr", editor: true },
];
