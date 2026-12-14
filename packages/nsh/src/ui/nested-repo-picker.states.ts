export type NestedRepoPickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  initiallyOpen?: boolean;
  props: {
    repositories: string[];
    selectedRepository: string | null;
    repositoryRoot?: string;
  };
};

export const pickerRoot = "/projects/workspace";
export const apiRepository = `${pickerRoot}/services/api`;
export const webRepository = `${pickerRoot}/web`;

const repositories = [pickerRoot, apiRepository, webRepository];
const longRepository = `${pickerRoot}/packages/repository-with-a-very-long-name`;
const rtlRoot = "/projects/مساحة-العمل";
const rtlRepository = `${rtlRoot}/الحزم/مستودع-طويل-لواجهة-المستخدم`;
const openRoot = "/src/tools";

export const nestedRepoPickerStates: readonly NestedRepoPickerState[] = [
  { id: "nested-repo-picker-base", width: 320, direction: "ltr", props: { repositories, selectedRepository: pickerRoot, repositoryRoot: pickerRoot } },
  { id: "nested-repo-picker-nested", width: 320, direction: "ltr", props: { repositories, selectedRepository: apiRepository, repositoryRoot: pickerRoot } },
  { id: "nested-repo-picker-empty", width: 320, direction: "ltr", props: { repositories: [], selectedRepository: null, repositoryRoot: pickerRoot } },
  { id: "nested-repo-picker-unselected", width: 320, direction: "ltr", props: { repositories, selectedRepository: null, repositoryRoot: pickerRoot } },
  { id: "nested-repo-picker-outside", width: 320, direction: "ltr", props: { repositories, selectedRepository: "/projects/workspace-other", repositoryRoot: pickerRoot } },
  { id: "nested-repo-picker-no-root", width: 320, direction: "ltr", props: { repositories: [webRepository], selectedRepository: webRepository } },
  { id: "nested-repo-picker-long", width: 320, direction: "ltr", props: { repositories: [longRepository], selectedRepository: longRepository, repositoryRoot: pickerRoot } },
  { id: "nested-repo-picker-narrow", width: 128, direction: "ltr", props: { repositories: [longRepository], selectedRepository: longRepository, repositoryRoot: pickerRoot } },
  { id: "nested-repo-picker-rtl", width: 192, direction: "rtl", props: { repositories: [rtlRoot, rtlRepository], selectedRepository: rtlRepository, repositoryRoot: rtlRoot } },
  { id: "nested-repo-picker-open", width: 320, direction: "ltr", initiallyOpen: true, props: { repositories: [openRoot, `${openRoot}/runner`], selectedRepository: openRoot, repositoryRoot: openRoot } },
];
