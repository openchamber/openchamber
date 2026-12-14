import type { SessionDraft } from "@/stores/useSessionDraftsStore";

type DraftFixture = {
  id: string;
  minutes: number;
  directory?: string;
  label?: string;
  text?: string;
  attachments?: SessionDraft["attachments"];
};

const longLabel = "مراجعة مسودة المشروع قبل النشر وإضافة تفاصيل الاختبارات التي أُجريت في بيئة التطوير";
const attachment: SessionDraft["attachments"][number] = {
  id: "note",
  filename: "note.txt",
  mimeType: "text/plain",
  size: 12,
  kind: "path",
  path: "/repo/note.txt",
};

const newest = { id: "newest", minutes: 3, directory: "/repo/", label: longLabel, text: ` \r\n  ${longLabel}  \r\nSecond line` };
const attachments = { id: "attachment", minutes: 7, text: " \n ", attachments: [attachment] };
const multipleAttachments = {
  id: "attachments",
  minutes: 9,
  attachments: [attachment, { ...attachment, id: "notes", filename: "notes.txt" }],
};
const excluded = [
  { id: "current", minutes: 1, label: "Draft already in the composer" },
  { id: "other", minutes: 2, directory: "/repo/subdir", label: "Draft in another directory" },
];
const many = [attachments, ...excluded, multipleAttachments, newest];
const overflow = [
  ...many,
  ...Array.from({ length: 12 }, (_, index) => ({ id: `extra-${index}`, minutes: 12 + index, label: `Follow-up ${index + 1}` })),
];

export type DraftsHerePickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  mobile?: boolean;
  open?: boolean;
  locale?: "ar";
  data: readonly DraftFixture[];
  gallery?: boolean;
  scope?: "chat" | "session" | "closed" | "other-runtime";
};

export const draftsHerePickerStates: readonly DraftsHerePickerState[] = [
  { id: "drafts-here-picker-empty", width: 360, direction: "ltr", data: excluded },
  { id: "drafts-here-picker-desktop", width: 360, direction: "ltr", data: many, gallery: true },
  { id: "drafts-here-picker-single", width: 360, direction: "ltr", data: [attachments, ...excluded] },
  { id: "drafts-here-picker-desktop-open", width: 360, direction: "ltr", data: many, open: true },
  { id: "drafts-here-picker-overflow", width: 360, direction: "ltr", data: overflow, open: true },
  { id: "drafts-here-picker-narrow", width: 176, direction: "ltr", data: many, gallery: true },
  { id: "drafts-here-picker-rtl", width: 360, direction: "rtl", data: many, locale: "ar", open: true },
  { id: "drafts-here-picker-mobile", width: 360, direction: "ltr", data: many, mobile: true, gallery: true },
  { id: "drafts-here-picker-mobile-open", width: 360, direction: "ltr", data: many, mobile: true, open: true },
  { id: "drafts-here-picker-mobile-empty", width: 360, direction: "ltr", data: excluded, mobile: true },
  { id: "drafts-here-picker-chat", width: 360, direction: "ltr", data: many, scope: "chat" },
  { id: "drafts-here-picker-session", width: 360, direction: "ltr", data: many, scope: "session" },
  { id: "drafts-here-picker-closed-draft", width: 360, direction: "ltr", data: many, scope: "closed" },
  { id: "drafts-here-picker-other-runtime", width: 360, direction: "ltr", data: many, scope: "other-runtime" },
];

export const draftPickerDirectory = "/repo";
export const draftPickerOpenId = "current";

export function pickerStates(stateID: string | undefined) {
  const selected = draftsHerePickerStates.find((state) => state.id === stateID);
  return selected ? [selected] : draftsHerePickerStates.filter((state) => state.gallery);
}

export function pickerDrafts(state: DraftsHerePickerState, now: number): SessionDraft[] {
  return state.data.map((draft) => {
    const updatedAt = now - draft.minutes * 60_000 - 10_000;
    return {
      id: draft.id,
      directory: draft.directory ?? draftPickerDirectory,
      projectId: "project",
      targetFolderId: "folder",
      text: draft.text ?? draft.label ?? "",
      attachments: draft.attachments ?? [],
      mentions: [],
      createdAt: updatedAt,
      updatedAt,
    };
  });
}
