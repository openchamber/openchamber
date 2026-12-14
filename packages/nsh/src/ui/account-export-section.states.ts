export type AccountExportSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  secretsAllowed: boolean;
  outcome: "success" | "pending" | "failed" | "sync_off";
};

export const accountExportFixtureLocale = "ar";
export const accountExportFixtureFilename = "account-export.tar.gz";
export const accountExportFixtureContents = "fixture archive";

export const accountExportSectionStates: readonly (readonly AccountExportSectionState[])[] = [
  [
    { id: "account-export-section-base", width: 320, direction: "ltr", secretsAllowed: true, outcome: "success" },
    { id: "account-export-section-no-secrets", width: 320, direction: "ltr", secretsAllowed: false, outcome: "success" },
    { id: "account-export-section-narrow", width: 160, direction: "ltr", secretsAllowed: true, outcome: "success" },
  ],
  [
    { id: "account-export-section-pending", width: 320, direction: "ltr", secretsAllowed: true, outcome: "pending" },
    { id: "account-export-section-failed", width: 320, direction: "ltr", secretsAllowed: true, outcome: "failed" },
    { id: "account-export-section-sync-off", width: 320, direction: "rtl", secretsAllowed: true, outcome: "sync_off" },
  ],
];
