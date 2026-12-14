export type RepositoryBindingEditorsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  editor: "auxiliary" | "grants";
};

export const REPOSITORY_BINDING_DIRECTORY = "/work/openchamber";

export const repositoryBindingEditorsStates: readonly RepositoryBindingEditorsState[] = [
  { id: "repository-binding-editors-auxiliary", width: 560, direction: "ltr", editor: "auxiliary" },
  { id: "repository-binding-editors-auxiliary-narrow", width: 260, direction: "ltr", editor: "auxiliary" },
  { id: "repository-binding-editors-auxiliary-rtl", width: 560, direction: "rtl", editor: "auxiliary" },
  { id: "repository-binding-editors-grants", width: 560, direction: "ltr", editor: "grants" },
];
