type DraftHeadingKey = "chat.emptyState.draftTitleWithProject" | "chat.emptyState.leadDraftTitleWithProject";

export type DraftProjectNameState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    label: string;
    trailingText?: string;
  };
  heading?: DraftHeadingKey;
};

export const draftProjectNameStates: readonly DraftProjectNameState[] = [
  { id: "draft-project-name-picker", width: 400, direction: "ltr", props: { label: "acme", trailingText: "?" } },
  { id: "draft-project-name-title", width: 640, direction: "ltr", props: { label: "lead" }, heading: "chat.emptyState.leadDraftTitleWithProject" },
  { id: "draft-project-name-static", width: 400, direction: "ltr", props: { label: "acme", trailingText: "?" } },
  { id: "draft-project-name-words", width: 400, direction: "ltr", props: { label: "Workspace", trailingText: " is ready" } },
  { id: "draft-project-name-punctuation-and-words", width: 480, direction: "ltr", props: { label: "Cafe\u0301", trailingText: ", welcome back" } },
  { id: "draft-project-name-empty-trailing", width: 400, direction: "ltr", props: { label: "Workspace", trailingText: "" } },
  { id: "draft-project-name-empty-label", width: 400, direction: "ltr", props: { label: "", trailingText: "?" } },
  { id: "draft-project-name-narrow", width: 160, direction: "ltr", props: { label: "An unusually long project name in a narrow heading" } },
  {
    id: "draft-project-name-rtl",
    width: 760,
    direction: "rtl",
    props: { label: "\u2068مشروع مساحة العمل التجريبية\u2069" },
    heading: "chat.emptyState.draftTitleWithProject",
  },
];
