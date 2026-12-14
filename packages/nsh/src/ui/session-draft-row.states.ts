import type { ProjectEntry } from "@/lib/api/types";
import type { SessionDraft } from "@/stores/useSessionDraftsStore";

export type SessionDraftRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  draft: SessionDraft;
  selected?: boolean;
  branch?: string;
  props: {
    depth: number;
    detailed: boolean;
    mixed: boolean;
    alwaysShowActions: boolean;
    mobileVariant: boolean;
  };
};

export const SESSION_DRAFT_ROW_PROJECTS: ProjectEntry[] = [
  { id: "project-openchamber", path: "/workspace/openchamber", label: "openchamber", color: null, icon: null },
  { id: "project-website", path: "/workspace/website", label: "website", color: null, icon: null },
];

const attachment = (id: string, filename: string) => ({ id, filename, mimeType: "image/png", size: 2048, kind: "data" as const });

const draft = (id: string, text: string, options: { attachments?: number; directory?: string; projectId?: string | null } = {}): SessionDraft => ({
  id,
  directory: options.directory ?? "/workspace/openchamber",
  projectId: options.projectId === undefined ? "project-openchamber" : options.projectId,
  text,
  mentions: [],
  attachments: Array.from({ length: options.attachments ?? 0 }, (_, index) => attachment(`${id}-file-${index}`, `screen-${index}.png`)),
  createdAt: 1,
  updatedAt: 1,
});

const ROW = { depth: 0, detailed: false, mixed: false, alwaysShowActions: false, mobileVariant: false };

const LONG = "Rework the sidebar's draft rows so a long first line truncates before the discard button instead of running under it";

export const sessionDraftRowStates: readonly SessionDraftRowState[] = [
  { id: "session-draft-row-base", width: 320, direction: "ltr", draft: draft("draft-base", "\n  Fix the flaky reconnect test\nsecond line"), props: ROW },
  { id: "session-draft-row-nested", width: 320, direction: "ltr", draft: draft("draft-nested", "Nested under a session"), props: { ...ROW, depth: 2 } },
  { id: "session-draft-row-attachment-only", width: 320, direction: "ltr", draft: draft("draft-one-file", "", { attachments: 1 }), props: ROW },
  { id: "session-draft-row-attachments-only", width: 320, direction: "ltr", draft: draft("draft-files", "  ", { attachments: 3 }), props: ROW },
  { id: "session-draft-row-text-and-attachment", width: 320, direction: "ltr", draft: draft("draft-text-file", "Look at this screenshot", { attachments: 2 }), props: ROW },
  { id: "session-draft-row-selected", width: 320, direction: "ltr", draft: draft("draft-selected", "The open draft"), selected: true, props: ROW },
  { id: "session-draft-row-actions", width: 320, direction: "ltr", draft: draft("draft-actions", "Actions always shown"), props: { ...ROW, alwaysShowActions: true } },
  { id: "session-draft-row-detailed-branch", width: 320, direction: "ltr", draft: draft("draft-branch", "On a branch", { directory: "/workspace/branchy", projectId: null }), branch: "feature/sidebar-drafts", props: { ...ROW, detailed: true } },
  { id: "session-draft-row-detailed-mixed", width: 320, direction: "ltr", draft: draft("draft-mixed", "In a mixed list", { attachments: 1, directory: "/workspace/website", projectId: "project-website" }), props: { ...ROW, detailed: true, mixed: true } },
  { id: "session-draft-row-detailed-plain", width: 320, direction: "ltr", draft: draft("draft-plain-detailed", "Detailed but nothing to show", { directory: "/workspace/nobranch", projectId: null }), props: { ...ROW, detailed: true } },
  { id: "session-draft-row-mobile", width: 320, direction: "ltr", draft: draft("draft-mobile", "Opened from the phone switcher"), props: { ...ROW, mobileVariant: true, alwaysShowActions: true } },
  { id: "session-draft-row-long", width: 320, direction: "ltr", draft: draft("draft-long", LONG), props: ROW },
  { id: "session-draft-row-narrow", width: 160, direction: "ltr", draft: draft("draft-narrow", LONG), props: ROW },
  { id: "session-draft-row-rtl", width: 320, direction: "rtl", draft: draft("draft-rtl", "مسودة لإصلاح الشريط الجانبي"), props: { ...ROW, detailed: true, mixed: true } },
];
