import type { OutboundProxySettingsProps } from "./outbound-proxy-settings";

type SettingsSnapshot = Omit<NonNullable<OutboundProxySettingsProps["outboundProxySetting"]>, "setDraft" | "save">;

export type OutboundProxySettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  setting: SettingsSnapshot;
  initialSubmitError?: OutboundProxySettingsProps["initialSubmitError"];
};

export const proxyUrl = "https://proxy.example:8443";
export const pendingProxyUrl = "https://pending.example:8443";
export const initialPendingProxyUrl = "https://pending-at-start.example:8443";
export const failingProxyUrl = "https://failed.example";
const longUrl = `https://${"long-gateway-name.".repeat(7)}example:8443`;
const empty = { saved: "", draft: "", loadFailed: false, saving: false };

function state(
  name: string,
  seed: Partial<SettingsSnapshot> = {},
  options: Partial<Pick<OutboundProxySettingsState, "direction" | "width" | "initialSubmitError">> = {},
): OutboundProxySettingsState {
  return {
    id: `outbound-proxy-settings-${name}`,
    width: 380,
    direction: "ltr",
    setting: { ...empty, ...seed },
    ...options,
  };
}

export const outboundProxySettingsColumns = [
  [
    state("empty"),
    state("configured", { saved: proxyUrl, draft: proxyUrl }),
    state("dirty", { draft: proxyUrl }),
    state("clear", { saved: proxyUrl }),
    state("trimmed-unchanged", { saved: proxyUrl, draft: `${proxyUrl}\u00a0` }),
    state("narrow", { draft: longUrl }, { width: 220 }),
  ],
  [
    state("loading", { saved: null }),
    state("load-failed", { saved: null, loadFailed: true }),
    state("saving", { draft: initialPendingProxyUrl, saving: true }),
    state("invalid", { draft: "https://proxy.example/path" }, { initialSubmitError: "invalid" }),
    state("save-failed", { draft: failingProxyUrl }, { initialSubmitError: "saveFailed" }),
    state("rtl", { saved: longUrl, draft: longUrl }, { direction: "rtl", width: 620 }),
  ],
];

export const outboundProxySettingsStates = outboundProxySettingsColumns.flat();
