export type KnowledgeSearchBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  project: string;
  placeholder?: string;
  query: string;
  initiallyOpen?: false;
};

export const knowledgeSearchBarNoMatch = "no matching entry";

export function knowledgeSearchBarNothingFound(query: string): boolean {
  return query === knowledgeSearchBarNoMatch;
}

export const knowledgeSearchBarStates: readonly KnowledgeSearchBarState[] = [
  { id: "knowledge-search-bar-closed", width: 360, direction: "ltr", project: "OpenChamber", query: "", initiallyOpen: false },
  { id: "knowledge-search-bar-matches", width: 360, direction: "ltr", project: "OpenChamber", query: "notes" },
  { id: "knowledge-search-bar-no-results", width: 360, direction: "ltr", project: "OpenChamber", query: knowledgeSearchBarNoMatch },
  { id: "knowledge-search-bar-narrow", width: 160, direction: "ltr", project: "OpenChamber", query: knowledgeSearchBarNoMatch },
  {
    id: "knowledge-search-bar-long-query",
    width: 240,
    direction: "ltr",
    project: "OpenChamber",
    query: "A long query about project notes, pending tasks, and implementation plans",
  },
  {
    id: "knowledge-search-bar-long-placeholder",
    width: 200,
    direction: "ltr",
    project: "Distributed infrastructure and observability tooling",
    placeholder: "Rechercher dans Distributed infrastructure and observability tooling",
    query: "",
  },
  {
    id: "knowledge-search-bar-rtl",
    width: 320,
    direction: "rtl",
    project: "ملاحظات المشروع",
    placeholder: "البحث في ملاحظات المشروع",
    query: "",
  },
  { id: "knowledge-search-bar-base", width: 360, direction: "ltr", project: "OpenChamber", query: "" },
];
