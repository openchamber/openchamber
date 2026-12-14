export type SavedSecretsListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    names: string[];
    disabled: boolean;
  };
};

export const savedSecretsListLocale = "de";

const names = ["EXAMPLE_API_KEY", "EXAMPLE_ACCESS_TOKEN", "EXAMPLE_PASSWORD"];
const longName = "EXAMPLE_INTEGRATION_SERVICE_AUTHENTICATION_TOKEN_FOR_DEVELOPMENT";

export const savedSecretsListStates: readonly SavedSecretsListState[] = [
  { id: "saved-secrets-list-base", width: 560, direction: "ltr", props: { names, disabled: false } },
  { id: "saved-secrets-list-empty", width: 320, direction: "ltr", props: { names: [], disabled: false } },
  { id: "saved-secrets-list-single", width: 320, direction: "ltr", props: { names: ["EXAMPLE_API_KEY"], disabled: false } },
  { id: "saved-secrets-list-disabled", width: 320, direction: "ltr", props: { names, disabled: true } },
  { id: "saved-secrets-list-narrow", width: 224, direction: "ltr", props: { names: [longName], disabled: false } },
  { id: "saved-secrets-list-rtl", width: 320, direction: "rtl", props: { names: [longName, "EXAMPLE_API_KEY"], disabled: false } },
];
