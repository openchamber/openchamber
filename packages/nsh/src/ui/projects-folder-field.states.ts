export type ProjectsFolderFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { value?: string; loadFailed?: boolean };
};

export const projectsFolderFixtureLocale = "fr";

export const projectsFolderFieldStates: readonly ProjectsFolderFieldState[] = [
  { id: "projects-folder-field-base", width: 432, direction: "ltr", props: { value: "~/work" } },
  { id: "projects-folder-field-empty", width: 360, direction: "ltr", props: { value: "" } },
  { id: "projects-folder-field-load-failed", width: 432, direction: "ltr", props: { loadFailed: true } },
  {
    id: "projects-folder-field-narrow",
    width: 192,
    direction: "ltr",
    props: { value: "~/projects/build-infrastructure/integration-tests/remote-machine-fixtures" },
  },
  { id: "projects-folder-field-rtl", width: 360, direction: "rtl", props: { value: "~/projects/مشاريع" } },
  { id: "projects-folder-field-loading", width: 360, direction: "ltr", props: {} },
];
