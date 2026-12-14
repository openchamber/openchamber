import type { ProjectNote } from "@/lib/projectContextApi";

export const NOTES_UNIT = "notes-section";
export const PROJECT = { id: "notes-fixture", path: "/workspace/notes-fixture" };
export const NOTE_TIME = Date.UTC(2024, 5, 10, 12);
export const NOTE_REST = "Keep the deployment checklist near the release notes.\n\n- Verify the package\n- Add release links\n- Ping the reviewers\n- Check that the README points at the right download after release.";
export const NOTE_BODY = `# Release notes\n\n${NOTE_REST}`;

export const NOTES: ProjectNote[] = [
  { id: "release", body: NOTE_BODY, source: "selection", origin: { sessionId: "ses_fixture", messageId: "msg_fixture" }, pinned: true, createdAt: NOTE_TIME, updatedAt: 0 },
  { id: "review", body: "Review the proposed copy", source: "agent", pinned: false, createdAt: NOTE_TIME, updatedAt: NOTE_TIME },
  { id: "manual", body: "Write the support reply", source: "manual", pinned: false, createdAt: NOTE_TIME, updatedAt: NOTE_TIME },
  { id: "untitled", body: "\n  ", source: "manual", pinned: false, createdAt: NOTE_TIME, updatedAt: NOTE_TIME },
];

export type NotesState = {
  id: string;
  width?: number;
  query?: string;
  disabled?: boolean;
  split?: boolean;
  open?: string;
  empty?: boolean;
  locale?: "ar" | "uk";
  failure?: "add" | "save" | "pin" | "delete";
};

export const notesSectionStates: readonly NotesState[] = [
  { id: NOTES_UNIT },
  { id: `${NOTES_UNIT}-empty`, empty: true },
  { id: `${NOTES_UNIT}-disabled`, disabled: true },
  { id: `${NOTES_UNIT}-filtered`, query: "proposed copy" },
  { id: `${NOTES_UNIT}-no-results`, query: "missing preview" },
  { id: `${NOTES_UNIT}-detail`, open: "release" },
  { id: `${NOTES_UNIT}-vanished`, open: "removed" },
  { id: `${NOTES_UNIT}-split`, split: true, width: 780, open: "release" },
  { id: `${NOTES_UNIT}-split-empty-detail`, split: true, width: 780 },
  { id: `${NOTES_UNIT}-narrow`, width: 240 },
  { id: `${NOTES_UNIT}-rtl`, locale: "ar" },
  { id: `${NOTES_UNIT}-uk`, locale: "uk" },
  { id: `${NOTES_UNIT}-add-failure`, failure: "add" },
  { id: `${NOTES_UNIT}-save-failure`, failure: "save", open: "release" },
  { id: `${NOTES_UNIT}-pin-failure`, failure: "pin", open: "release" },
  { id: `${NOTES_UNIT}-delete-failure`, failure: "delete", open: "release" },
];

export function notesState(id: string | null | undefined): NotesState {
  return notesSectionStates.find((state) => state.id === id) ?? notesSectionStates[0];
}
