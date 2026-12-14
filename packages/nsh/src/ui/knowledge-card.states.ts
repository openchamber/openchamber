export type KnowledgeCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  entryId: string;
  selected?: boolean;
  label: string;
  title: string;
  body?: string;
  footer?: string;
  actions?: boolean;
  menu?: boolean;
};

const LONG_TITLE = "Decide how the sidebar groups worktrees that belong to the same repository but live under different folders";

export const knowledgeCardStates: readonly KnowledgeCardState[] = [
  { id: "knowledge-card-base", width: 320, direction: "ltr", entryId: "note-1", label: "Open note: Release checklist", title: "Release checklist", body: "Tag, build, upload, then announce.", footer: "Updated 2 hours ago", actions: true, menu: true },
  { id: "knowledge-card-selected", width: 320, direction: "ltr", entryId: "note-2", selected: true, label: "Open note: Release checklist", title: "Release checklist", body: "Tag, build, upload, then announce.", footer: "Updated 2 hours ago", actions: true },
  { id: "knowledge-card-header-only", width: 320, direction: "ltr", entryId: "todo-1", label: "Open todo: Fix the flaky test", title: "Fix the flaky test" },
  { id: "knowledge-card-long", width: 320, direction: "ltr", entryId: "plan-1", label: `Open plan: ${LONG_TITLE}`, title: LONG_TITLE, body: "A plan that runs long enough to wrap over more than one line inside the card's body text.", actions: true },
  { id: "knowledge-card-narrow", width: 180, direction: "ltr", entryId: "note-3", label: "Open note: Release checklist", title: "Release checklist", body: "Tag, build, upload, then announce.", actions: true },
  { id: "knowledge-card-rtl", width: 320, direction: "rtl", entryId: "note-4", label: "فتح الملاحظة: قائمة الإصدار", title: "قائمة الإصدار", body: "وسم، بناء، رفع، ثم إعلان.", footer: "قبل ساعتين", actions: true },
];
