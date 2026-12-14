export type PreviewDomainFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  storedValue?: string;
  phase?: "load-failed" | "saving" | "invalid" | "save-failed" | "save-failed-invalid" | "retrying";
};

export const previewDomainLocale = "fr";
export const invalidDomain = "https://preview.example.net/path";
export const insecureDomain = "http://preview.example.net";
export const updatedDomain = "https://new.example.net";
export const failingDomain = "https://unwritable.example.net";
export const savingDomain = "https://pending.example.net";
export const retryDomain = "https://retry.example.net";

const savedDomain = "https://previews.example.net";
const longDomain = "https://engineering-preview-environments.builds.example.net";

export const previewDomainFieldStates: readonly PreviewDomainFieldState[] = [
  { id: "preview-domain-field-empty", width: 416, direction: "ltr", storedValue: "" },
  { id: "preview-domain-field-filled", width: 416, direction: "ltr", storedValue: savedDomain },
  { id: "preview-domain-field-loading", width: 416, direction: "ltr" },
  { id: "preview-domain-field-unavailable", width: 416, direction: "ltr", phase: "load-failed" },
  { id: "preview-domain-field-invalid", width: 416, direction: "ltr", storedValue: "", phase: "invalid" },
  { id: "preview-domain-field-save-failed", width: 416, direction: "ltr", storedValue: savedDomain, phase: "save-failed" },
  { id: "preview-domain-field-both-errors", width: 416, direction: "ltr", storedValue: savedDomain, phase: "save-failed-invalid" },
  { id: "preview-domain-field-narrow", width: 172, direction: "ltr", storedValue: longDomain },
  { id: "preview-domain-field-rtl", width: 416, direction: "rtl", storedValue: longDomain },
  { id: "preview-domain-field-retrying", width: 416, direction: "ltr", storedValue: savedDomain, phase: "retrying" },
  { id: "preview-domain-field-saving", width: 416, direction: "ltr", storedValue: savedDomain, phase: "saving" },
];
