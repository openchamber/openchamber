import type { SessionActivityIndicatorProps } from "./session-activity-indicator";

type Props = Omit<SessionActivityIndicatorProps, "testID">;

const prefix = "session-activity-indicator";

export const indicatorFixture = {
  animation: `${prefix}-toggle-animation`,
  language: `${prefix}-change-language`,
  translated: `${prefix}-language-ar`,
  gap: 8,
  paddingBlock: 48,
  paddingInline: 156,
  controlHeight: 28,
  controlWidth: 224,
  animationKey: "settings.openchamber.visual.field.animatedActivityIndicators",
  languageKey: "common.language.arabic",
} as const;

function frame(name: string, props: Props, width = 216, direction: "ltr" | "rtl" = "ltr") {
  return { id: `${prefix}-${name}`, props, width, direction };
}

export const sessionActivityIndicatorStates = [
  frame("running", { state: "running" }),
  frame("workflow", { state: "workflow" }),
  frame("subagent", { state: "subagent", runningClassName: "h-2 w-2 opacity-40" }),
  frame("shell", { state: "shell" }),
  frame("image", { state: "image" }),
  frame("pull-request", { state: "pullRequest" }),
  frame("extension-wait", { state: "extensionWait" }),
  frame("failed", { state: "failed", runningClassName: "h-2 w-2 opacity-40" }),
  frame("unread", { state: "unread", runningClassName: "h-2 w-2 opacity-40" }),
  frame("narrow", { state: "shell", className: "ms-1.5 size-3.5", tooltip: true }, 20),
  frame("rtl", { state: "extensionWait", className: "ms-1.5 size-3.5", tooltip: true }, 128, "rtl"),
] as const;
