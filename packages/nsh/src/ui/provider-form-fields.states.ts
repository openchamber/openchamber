import type { FormField, FormValue } from "@/lib/opencode/model";

export type ProviderFormFieldsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  fields: FormField[];
  values: Record<string, FormValue>;
};

const region: FormField = {
  key: "region",
  type: "string",
  title: "Region",
  description: "Where requests are served from",
  options: [
    { value: "us-east-1", label: "US East", description: "Virginia" },
    { value: "eu-west-1", label: "EU West" },
  ],
  custom: true,
};

const apiKey: FormField = { key: "apiKey", type: "string", title: "API key", placeholder: "sk-…" };
const baseUrl: FormField = { key: "baseUrl", type: "string", placeholder: "https://api.example.com/v1" };
const streaming: FormField = { key: "streaming", type: "boolean", title: "Stream responses" };
const timeout: FormField = { key: "timeout", type: "number", title: "Timeout" };
const scopes: FormField = {
  key: "scopes",
  type: "multiselect",
  title: "Scopes",
  options: [
    { value: "read", label: "Read" },
    { value: "write", label: "Write" },
  ],
};
const externalConsole: FormField = { key: "console", type: "external", title: "Create a key in the console", url: "https://console.example.com/keys" };
const longDescription: FormField = {
  key: "project",
  type: "string",
  title: "Project",
  description:
    "The billing project the requests are charged to. Leave it empty to use the default project of the key, which is the first project the account created.",
  placeholder: "my-project",
};

export const providerFormFieldsStates: readonly ProviderFormFieldsState[] = [
  { id: "provider-form-fields-select", width: 420, direction: "ltr", fields: [region], values: { region: "us-east-1" } },
  { id: "provider-form-fields-select-empty", width: 420, direction: "ltr", fields: [region], values: {} },
  { id: "provider-form-fields-text", width: 420, direction: "ltr", fields: [apiKey, baseUrl], values: { apiKey: "" } },
  { id: "provider-form-fields-filled", width: 420, direction: "ltr", fields: [apiKey], values: { apiKey: "sk-live-123" } },
  { id: "provider-form-fields-boolean", width: 420, direction: "ltr", fields: [streaming], values: { streaming: true } },
  { id: "provider-form-fields-number", width: 420, direction: "ltr", fields: [timeout], values: { timeout: 30 } },
  { id: "provider-form-fields-multiselect", width: 420, direction: "ltr", fields: [scopes], values: { scopes: "read" } },
  { id: "provider-form-fields-external", width: 420, direction: "ltr", fields: [externalConsole], values: {} },
  { id: "provider-form-fields-long", width: 420, direction: "ltr", fields: [longDescription], values: {} },
  { id: "provider-form-fields-narrow", width: 200, direction: "ltr", fields: [region, apiKey], values: { region: "eu-west-1" } },
  { id: "provider-form-fields-rtl", width: 420, direction: "rtl", fields: [region, streaming, externalConsole], values: { region: "us-east-1", streaming: false } },
];
