export type EnvironmentVariablesEditorFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  names: string[];
  disabled?: boolean;
  pending?: boolean;
};

export const environmentVariablesEditorStates: readonly EnvironmentVariablesEditorFixtureState[] = [
  { id: "environment-variables-editor-base", width: 560, direction: "ltr", names: ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "NODE_OPTIONS"] },
  { id: "environment-variables-editor-empty", width: 560, direction: "ltr", names: [] },
  { id: "environment-variables-editor-disabled", width: 560, direction: "ltr", names: ["ANTHROPIC_API_KEY"], disabled: true },
  { id: "environment-variables-editor-long", width: 560, direction: "ltr", names: ["A_VARIABLE_NAME_LONG_ENOUGH_TO_RUN_PAST_THE_ROW_AND_TRUNCATE_BEFORE_THE_BUTTONS"] },
  { id: "environment-variables-editor-narrow", width: 240, direction: "ltr", names: ["ANTHROPIC_API_KEY", "GITHUB_TOKEN"] },
  { id: "environment-variables-editor-pending", width: 560, direction: "ltr", names: ["ANTHROPIC_API_KEY", "GITHUB_TOKEN"], pending: true },
  { id: "environment-variables-editor-rtl", width: 560, direction: "rtl", names: ["ANTHROPIC_API_KEY", "GITHUB_TOKEN"] },
];
