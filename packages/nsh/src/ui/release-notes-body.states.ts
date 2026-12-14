import type { ReleaseNotesContent } from "@/components/update/releaseNotes";

export type ReleaseNotesBodyState = { id: string; width: number; direction: "ltr" | "rtl"; folded: boolean; notes: ReleaseNotesContent };

const FULL: ReleaseNotesContent = {
  title: "Native sidebar preview",
  intro: "The sidebar now runs natively on macOS. Thanks @someone for the report.",
  groups: [
    { key: "new", bullets: ["Native sidebar", "Session search", "Folder drag and drop", "Release notes in the update dialog"] },
    { key: "improvements", bullets: ["Faster startup"] },
    { key: "fixes", bullets: ["The composer keeps its draft", "Довгі назви сесій більше не ламають рядок"] },
  ],
};

export const releaseNotesBodyStates: readonly ReleaseNotesBodyState[] = [
  { id: "release-notes-body-full", width: 480, direction: "ltr", folded: false, notes: FULL },
  { id: "release-notes-body-folded", width: 480, direction: "ltr", folded: true, notes: FULL },
  { id: "release-notes-body-plain", width: 480, direction: "ltr", folded: true, notes: { title: null, intro: null, groups: [{ key: "fixes", bullets: ["One fix"] }] } },
  { id: "release-notes-body-narrow", width: 240, direction: "ltr", folded: false, notes: FULL },
  { id: "release-notes-body-rtl", width: 480, direction: "rtl", folded: true, notes: FULL },
];
