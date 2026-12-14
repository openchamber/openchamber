import type { UpdateInfo } from "@/lib/desktop";

export const noticeLocale = "uk";
export const noticeVersion = "1.9.0";
export const noticeRelease = { available: true, currentVersion: noticeVersion, version: "2.9.0" } satisfies UpdateInfo;
export const noticeError = "The update service timed out while contacting the release registry.";
export const noticeCommand = "sudo openchamber update --channel stable";
export const noticeID = (name: string) => `outdated-server-notice-${name}`;

type Result = { info: UpdateInfo } | { error: string | null } | "pending";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  version: string;
  checked?: boolean;
  result: Result;
};

export function initialNoticeOffer(state: State) {
  if (!state.checked) return { kind: "idle" } as const;
  if (state.result === "pending") return { kind: "checking" } as const;
  if ("error" in state.result) return { kind: "manual", info: null, error: state.result.error } as const;
  return { kind: "manual", info: state.result.info, error: null } as const;
}

const unavailable = { info: { available: false, currentVersion: noticeVersion } };

const state = (name: string, fields: Partial<Omit<State, "id">> = {}): State => ({
  id: noticeID(name), width: 364, direction: "ltr", version: noticeVersion, result: unavailable, ...fields,
});

export const outdatedServerNoticeColumns = [
  [
    state("base", { result: { info: noticeRelease } }),
    state("pending-press", { result: "pending" }),
    state("checking", { checked: true, result: "pending" }),
    state("narrow", { width: 230, version: "1.9.0-canary.20261208.9" }),
  ],
  [
    state("no-update", { checked: true }),
    state("check-error", { checked: true, result: { error: noticeError } }),
    state("empty-error", { checked: true, result: { error: null } }),
  ],
  [
    state("opencode-blocked", {
      checked: true,
      result: { info: { ...noticeRelease, installBlocked: "opencode-version", requiredOpenCodeVersion: "2.2.0", openCodeVersion: "2.0.0" } },
    }),
    state("desktop-blocked", { checked: true, result: { info: { ...noticeRelease, installBlocked: "desktop-host" } } }),
    state("rtl", {
      checked: true, direction: "rtl", result: { info: { ...noticeRelease, installBlocked: "service-manager", updateCommand: noticeCommand } },
    }),
  ],
] satisfies State[][];

export const outdatedServerNoticeStates = outdatedServerNoticeColumns.flat();
