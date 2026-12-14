export const OPEN_CODE_UPDATE_UNIT = "open-code-update-toast";
export const OFFER_ID = "opencode-update-available";
export const PROGRESS_ID = "opencode-upgrade-progress";
export const DISMISSED_KEY = "opencode-update-toast-dismissed-version";
export const FIXTURE_WIDTH = 1280;
export const FIXTURE_HEIGHT = 800;
export const VERSION = "2.3.0";
export const SERVER_ERROR = "The package manager cannot replace the current OpenCode installation.";

export type UpgradeStatusBody = {
  available: boolean | null;
  currentVersion?: string | null;
  latestVersion?: string | null;
  upgrade?: { supported: boolean };
  error?: string;
};

const available: UpgradeStatusBody = {
  available: true, currentVersion: "2.2.6", latestVersion: VERSION, upgrade: { supported: true },
};
const manual: UpgradeStatusBody = { ...available, upgrade: { supported: false } };

export const statusCases = {
  available,
  upToDate: { available: false, currentVersion: "2.2.6", latestVersion: "2.2.6" },
  unmanaged: { available: false, currentVersion: null, latestVersion: null },
  bridgeError: { available: null, error: "registry unreachable" },
  lookupFailed: { available: null, currentVersion: "2.2.6", latestVersion: null },
} satisfies Record<string, UpgradeStatusBody>;

type Outcome = "pending" | "version" | "no-version" | "error" | "fallback-error";

export type OpenCodeUpdateToastState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  status: UpgradeStatusBody;
  enabled: boolean;
  dismissedVersion?: string;
  startUpgrade: boolean;
  outcome: Outcome;
  visible?: "offer" | "progress";
};

function state(name: string, overrides: Partial<Omit<OpenCodeUpdateToastState, "id">> = {}): OpenCodeUpdateToastState {
  return {
    id: `${OPEN_CODE_UPDATE_UNIT}-${name}`,
    width: 404,
    direction: "ltr",
    locale: "en",
    status: available,
    enabled: true,
    startUpgrade: false,
    outcome: "version",
    visible: "offer",
    ...overrides,
  };
}

export const openCodeUpdateToastStates = [
  state("available"),
  state("manual", { status: manual }),
  state("upgrading", { startUpgrade: true, outcome: "pending", visible: "progress" }),
  state("updated", { startUpgrade: true, visible: "progress" }),
  state("updated-no-version", { startUpgrade: true, outcome: "no-version", visible: "progress" }),
  state("error", { startUpgrade: true, outcome: "error", visible: "progress" }),
  state("fallback-error", { startUpgrade: true, outcome: "fallback-error", visible: "progress" }),
  state("narrow", { width: 320, status: manual }),
  state("rtl", {
    direction: "rtl",
    locale: "ar",
    status: { ...manual, latestVersion: "2.3.0-preview.2026-12-10-extended-support" },
  }),
  state("no-update", { status: statusCases.upToDate, visible: undefined }),
  state("disabled", { enabled: false, visible: undefined }),
  state("dismissed", { dismissedVersion: VERSION, visible: undefined }),
] as const;

export const selectUpdateToastState = (requested?: string) =>
  openCodeUpdateToastStates.find(({ id }) => id === requested) ?? openCodeUpdateToastStates[0];
