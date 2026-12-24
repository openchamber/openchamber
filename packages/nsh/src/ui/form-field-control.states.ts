import type { FormValues } from "@/components/chat/formCardState";
import type { FormField } from "@/lib/opencode/model";

export type FormFieldControlState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  field: FormField;
  values?: FormValues;
  missing?: string[];
  showErrors?: boolean;
  isResponding?: boolean;
};

const value = (patch: Partial<FormValues[string]>): FormValues[string] => ({
  text: "",
  number: null,
  boolean: false,
  selected: [],
  custom: false,
  acknowledged: false,
  ...patch,
});

const runtime: FormField = {
  key: "runtime",
  type: "string",
  title: "Runtime",
  description: "Which **runtime** runs the tests.",
  required: true,
  options: [
    { value: "bun", label: "Bun (recommended)", description: "Fast startup, matches CI" },
    { value: "node", label: "Node" },
  ],
};

const targets: FormField = {
  key: "targets",
  type: "multiselect",
  title: "Targets",
  options: [
    { value: "web", label: "Web" },
    { value: "desktop", label: "Desktop" },
    { value: "mobile", label: "Mobile" },
  ],
  custom: true,
};

export const formFieldControlStates: readonly FormFieldControlState[] = [
  { id: "form-field-control-external", width: 420, direction: "ltr", field: { key: "docs", type: "external", url: "https://example.com/docs", title: "Read the setup guide" } },
  { id: "form-field-control-boolean", width: 420, direction: "ltr", field: { key: "confirm", type: "boolean", title: "Deploy after merge" } },
  {
    id: "form-field-control-boolean-on",
    width: 420,
    direction: "ltr",
    field: { key: "confirm", type: "boolean", title: "Deploy after merge" },
    values: { confirm: value({ boolean: true }) },
  },
  { id: "form-field-control-number", width: 420, direction: "ltr", field: { key: "ratio", type: "number", title: "Sample ratio", minimum: 0, maximum: 1 }, values: { ratio: value({ number: 0.25 }) } },
  { id: "form-field-control-integer", width: 420, direction: "ltr", field: { key: "retries", type: "integer", title: "Retries" } },
  { id: "form-field-control-options", width: 420, direction: "ltr", field: runtime },
  { id: "form-field-control-options-selected", width: 420, direction: "ltr", field: runtime, values: { runtime: value({ selected: ["bun"] }) } },
  { id: "form-field-control-multiselect", width: 420, direction: "ltr", field: targets, values: { targets: value({ selected: ["web", "mobile"] }) } },
  {
    id: "form-field-control-custom",
    width: 420,
    direction: "ltr",
    field: { ...runtime, custom: true },
    values: { runtime: value({ custom: true, text: "Deno with the node compatibility flag" }) },
  },
  { id: "form-field-control-text", width: 420, direction: "ltr", field: { key: "summary", type: "string", title: "Summary" } },
  { id: "form-field-control-placeholder", width: 420, direction: "ltr", field: { key: "branch", type: "string", placeholder: "feature/name" } },
  { id: "form-field-control-missing", width: 420, direction: "ltr", field: { ...runtime }, missing: ["runtime"], showErrors: true },
  { id: "form-field-control-responding", width: 420, direction: "ltr", field: runtime, values: { runtime: value({ selected: ["node"] }) }, isResponding: true },
  {
    id: "form-field-control-long",
    width: 220,
    direction: "ltr",
    field: {
      key: "note",
      type: "string",
      title: "A field title long enough to wrap onto a second line in a narrow column",
      options: [{ value: "x", label: "an-option-label-without-spaces-that-must-break-anywhere" }],
    },
  },
  {
    id: "form-field-control-rtl",
    width: 420,
    direction: "ltr",
    field: { key: "lang", type: "string", title: "اختر اللغة", options: [{ value: "ar", label: "العربية" }, { value: "he", label: "עברית" }] },
  },
  { id: "form-field-control-direction-rtl", width: 420, direction: "rtl", field: { key: "summary", type: "string", title: "Summary" } },
];
