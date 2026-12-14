type BannerText = "chat.container.readOnlySubagentPromptBanner" | "chat.container.readOnlyOperatorChildPromptBanner";

export const stopLabelKey = "chat.chatInput.actions.stopGeneratingAria";
export const leadingLabelKey = "chat.leadDigest.track.waiting";
export const actionLabelKey = "gitView.common.done";

export type ReadOnlyPromptBannerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  text: BannerText | "";
  stop?: "named" | "unnamed";
  leading?: boolean;
  action?: boolean;
  offline?: boolean;
  wider?: boolean;
  paddingScale?: number;
};

const subagent = "chat.container.readOnlySubagentPromptBanner";

export const readOnlyPromptBannerStates: readonly ReadOnlyPromptBannerState[] = [
  { id: "read-only-prompt-banner-base", width: 840, direction: "ltr", text: subagent },
  { id: "read-only-prompt-banner-enabled", width: 460, direction: "ltr", text: subagent, stop: "named" },
  { id: "read-only-prompt-banner-offline", width: 550, direction: "ltr", text: subagent, stop: "named", offline: true },
  { id: "read-only-prompt-banner-offline-idle", width: 460, direction: "ltr", text: subagent, offline: true },
  { id: "read-only-prompt-banner-leading", width: 460, direction: "ltr", text: subagent, leading: true },
  { id: "read-only-prompt-banner-action", width: 460, direction: "ltr", text: subagent, action: true },
  { id: "read-only-prompt-banner-unlabeled", width: 460, direction: "ltr", text: subagent, stop: "unnamed" },
  { id: "read-only-prompt-banner-empty", width: 460, direction: "ltr", text: "" },
  { id: "read-only-prompt-banner-narrow", width: 180, direction: "ltr", text: subagent },
  { id: "read-only-prompt-banner-wider", width: 1080, direction: "ltr", text: subagent, wider: true, paddingScale: 1.25 },
  {
    id: "read-only-prompt-banner-rtl",
    width: 680,
    direction: "rtl",
    text: "chat.container.readOnlyOperatorChildPromptBanner",
    leading: true,
    action: true,
    stop: "named",
  },
];
