export const fileDiscardUnit = "render-file-discard-dialog";

export type FileDiscardDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "fr" | "ar";
  props: {
    confirmDiscardOpen?: boolean;
    isSaving?: boolean;
    paths?: string[];
    savingDrafts?: boolean;
  };
  retrySave?: boolean;
};

const frame = { width: 1280, height: 800, direction: "ltr", locale: "en" } as const;
const paths = ["/workspace/notes/draft.md", "/workspace/src/draft.md"];
const longPath = "/workspace/notes/quarterly-planning-and-release-notes-with-the-unpublished-changes-from-the-editor.md";

export const renderFileDiscardDialogStates: readonly FileDiscardDialogState[] = [
  { ...frame, id: `${fileDiscardUnit}-drafts`, props: { paths } },
  { ...frame, id: `${fileDiscardUnit}-closed`, props: {} },
  { ...frame, id: `${fileDiscardUnit}-canvas`, props: { confirmDiscardOpen: true } },
  { ...frame, id: `${fileDiscardUnit}-canvas-saving`, props: { confirmDiscardOpen: true, isSaving: true } },
  { ...frame, id: `${fileDiscardUnit}-drafts-saving`, props: { paths, savingDrafts: true } },
  { ...frame, id: `${fileDiscardUnit}-empty`, props: { paths: [] } },
  { ...frame, id: `${fileDiscardUnit}-canvas-first`, props: { confirmDiscardOpen: true, paths, savingDrafts: true } },
  { ...frame, id: `${fileDiscardUnit}-retry`, props: { paths }, retrySave: true },
  { ...frame, id: `${fileDiscardUnit}-narrow`, width: 320, height: 480, locale: "fr", props: { paths: [longPath] } },
  { ...frame, id: `${fileDiscardUnit}-rtl`, locale: "ar", direction: "rtl", props: { paths: ["/workspace/ملاحظات/مسودة.md"] } },
];

export function fileDiscardState(id: string) {
  return renderFileDiscardDialogStates.find((state) => state.id === id) ?? renderFileDiscardDialogStates[0];
}
