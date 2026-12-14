export type KnowledgeSplitState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "de" | "ar";
  props: {
    list: readonly string[];
    detail: string | null;
    emptyLabel:
      | "rightSidebar.contextNotesTodo.notes.selectHint"
      | "rightSidebar.contextNotesTodo.memory.selectHint"
      | "rightSidebar.contextNotesTodo.plans.selectHint";
  };
};

const notesHint = "rightSidebar.contextNotesTodo.notes.selectHint";

export const knowledgeSplitStates: readonly KnowledgeSplitState[] = [
  {
    id: "knowledge-split-unselected",
    width: 1040,
    height: 128,
    direction: "ltr",
    locale: "en",
    props: { list: ["Release checklist", "Deployment notes"], detail: null, emptyLabel: notesHint },
  },
  {
    id: "knowledge-split-open",
    width: 1040,
    height: 128,
    direction: "ltr",
    locale: "en",
    props: {
      list: ["Scope", "Test plan", "Rollout", "Changelog", "Review", "Publish", "Verify", "Wrap up"],
      detail: "Review the rollout before publishing.",
      emptyLabel: "rightSidebar.contextNotesTodo.plans.selectHint",
    },
  },
  {
    id: "knowledge-split-empty",
    width: 1040,
    height: 128,
    direction: "ltr",
    locale: "en",
    props: { list: [], detail: null, emptyLabel: "rightSidebar.contextNotesTodo.memory.selectHint" },
  },
  {
    id: "knowledge-split-narrow",
    width: 550,
    height: 128,
    direction: "ltr",
    locale: "de",
    props: { list: ["Projektübersicht"], detail: null, emptyLabel: notesHint },
  },
  {
    id: "knowledge-split-rtl",
    width: 1040,
    height: 128,
    direction: "rtl",
    locale: "ar",
    props: { list: ["ملاحظات المشروع"], detail: null, emptyLabel: notesHint },
  },
];
