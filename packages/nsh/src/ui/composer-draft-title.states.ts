export type ComposerDraftTitleState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  template: { key: keyof typeof composerDraftTitleKeys } | { text: string };
  projectLabel: string | null;
};

export const composerDraftTitleKeys = {
  draft: "chat.emptyState.draftTitle",
  project: "chat.emptyState.draftTitleWithProject",
  lead: "chat.emptyState.leadDraftTitleWithProject",
} as const;

export const composerDraftTitleStates: readonly ComposerDraftTitleState[] = [
  { id: "composer-draft-title-picker", width: 620, direction: "ltr", template: { key: "lead" }, projectLabel: "lead" },
  { id: "composer-draft-title-static", width: 620, direction: "ltr", template: { key: "project" }, projectLabel: "acme" },
  { id: "composer-draft-title-no-project", width: 620, direction: "ltr", template: { key: "draft" }, projectLabel: null },
  { id: "composer-draft-title-empty-label", width: 620, direction: "ltr", template: { key: "project" }, projectLabel: "" },
  { id: "composer-draft-title-no-slot", width: 620, direction: "ltr", template: { key: "draft" }, projectLabel: "acme" },
  { id: "composer-draft-title-empty", width: 620, direction: "ltr", template: { text: "" }, projectLabel: "acme" },
  { id: "composer-draft-title-first-slot", width: 620, direction: "ltr", template: { text: "{project} / {project}" }, projectLabel: "acme" },
  { id: "composer-draft-title-narrow", width: 192, direction: "ltr", template: { text: "{project}" }, projectLabel: "OpenChamberProjectInfrastructure" },
  { id: "composer-draft-title-rtl", width: 620, direction: "rtl", template: { text: "على ماذا نعمل في {project}؟" }, projectLabel: "OpenChamber Infrastructure" },
  { id: "composer-draft-title-rtl-label", width: 620, direction: "ltr", template: { key: "project" }, projectLabel: "البنية التحتية" },
];
