export const safetyCodeFixtureLocale = "fr";
export const safetyCodeFeedbackId = "safety-code-section-copy-feedback";
export const safetyCodeQrText = "openchamber://safety/fixture-account/fixture-root";

type SafetyCodeSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { code: string; accountId: string; root: string | null };
  qr: "ready" | "absent" | "failed";
  copyFails?: boolean;
};

const sample = { code: "ABCD EFGH IJKL", accountId: "fixture-account", root: "fixture-root" };

export const safetyCodeSectionColumns: readonly (readonly SafetyCodeSectionState[])[] = [
  [
    { id: "safety-code-section-base", width: 520, direction: "ltr", props: sample, qr: "ready" },
    { id: "safety-code-section-without-root", width: 520, direction: "ltr", props: { ...sample, root: null }, qr: "absent" },
    { id: "safety-code-section-empty-code", width: 520, direction: "ltr", props: { ...sample, code: "", root: null }, qr: "absent" },
  ],
  [
    { id: "safety-code-section-qr-error", width: 520, direction: "ltr", props: { ...sample, root: "x".repeat(4_000) }, qr: "failed", copyFails: true },
    { id: "safety-code-section-narrow", width: 260, direction: "ltr", props: { ...sample, code: "ABCD EFGH IJKL MNOP QRST" }, qr: "ready" },
    { id: "safety-code-section-rtl", width: 520, direction: "rtl", props: sample, qr: "ready" },
  ],
];

export const safetyCodeSectionStates = safetyCodeSectionColumns.flat();
