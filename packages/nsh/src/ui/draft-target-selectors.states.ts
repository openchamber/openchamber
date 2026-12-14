import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";

export const draftTargetProjects: readonly DraftTargetProject[] = [
  { id: "proj-app", path: "/Users/dev/app", label: "app", kind: "project" },
  { id: "proj-docs", path: "/Users/dev/docs", label: "Documentation site with a long name", kind: "project" },
  { id: "chats", path: "/Users/dev/.openchamber/chats", label: "Chats", kind: "chat" },
];

export type DraftTargetSelectorsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  selectedProjectId: string;
};

export const draftTargetSelectorsStates: readonly DraftTargetSelectorsState[] = [
  { id: "draft-target-selectors-project", width: 640, direction: "ltr", selectedProjectId: "proj-app" },
  { id: "draft-target-selectors-chat", width: 640, direction: "ltr", selectedProjectId: "chats" },
  { id: "draft-target-selectors-long", width: 320, direction: "ltr", selectedProjectId: "proj-docs" },
  { id: "draft-target-selectors-rtl", width: 640, direction: "rtl", selectedProjectId: "proj-app" },
];
