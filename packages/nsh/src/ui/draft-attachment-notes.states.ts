import type { SessionDraft } from "@/stores/useSessionDraftsStore";

export type DraftAttachmentNotesState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  draft: SessionDraft;
};

export const draftAttachmentNotesLocale = "ar";

const draft: SessionDraft = {
  id: "draft-with-attachment-notes",
  directory: "/project",
  projectId: null,
  text: "",
  mentions: [],
  attachments: [],
  attachmentNotes: [
    { id: "large-named", reason: "too-large", filename: "DesignReviewPresentationForTheInternationalRelease.pdf", size: 2_621_440 },
    { id: "large-unnamed", reason: "too-large", size: 0 },
    { id: "machine-named", reason: "machine-bound", filename: "design.png", size: 1_536 },
    { id: "machine-unnamed", reason: "machine-bound", size: 80 },
  ],
  createdAt: 1,
  updatedAt: 1,
};

export const emptyDraftAttachmentNotesState: DraftAttachmentNotesState = {
  id: "draft-attachment-notes-empty",
  width: 640,
  direction: "ltr",
  draft: { ...draft, id: "draft-without-attachment-notes", attachmentNotes: [] },
};

export const draftAttachmentNotesStates: readonly DraftAttachmentNotesState[] = [
  { id: "draft-attachment-notes-base", width: 640, direction: "ltr", draft },
  { id: "draft-attachment-notes-narrow", width: 256, direction: "ltr", draft },
  { id: "draft-attachment-notes-rtl", width: 640, direction: "rtl", draft },
  emptyDraftAttachmentNotesState,
];

export const draftAttachmentNotesEmptyScenarios = ["closed", "no-draft-id", "missing-draft", "other-runtime", "no-snapshot"] as const;

export const draftAttachmentNotesScenario = (state?: string | null) =>
  draftAttachmentNotesEmptyScenarios.find((scenario) => state === scenario || state === `draft-attachment-notes-${scenario}`);
