import type { MiniChatTarget } from "./hotkeys";
import type { UpdateIdleState } from "./idle-update";
import type { TraySnapshot } from "./tray";
import type { WindowLink } from "./window-link";

export type DesktopPlatform = "macos" | "windows" | "linux";

export type DesktopValue = null | boolean | number | string | Uint8Array | readonly DesktopValue[] | { readonly [key: string]: DesktopValue | undefined };

export type DesktopEvent = { payload?: DesktopValue };

export type DesktopShellOptions = {
  platform: DesktopPlatform;
  dispatch?: (windowId: string, event: string, detail: DesktopValue | undefined) => void;
  openAppWindow?: () => void;
  openMiniChat?: (target: MiniChatTarget) => void;
  readUpdateIdle?: () => Promise<UpdateIdleState>;
  showIdleUpdateCountdown?: (seconds: number | null) => void;
  openContextWindow?: (ownerId: string) => void;
  openHostWindow?: (target: HostWindowTarget) => void;
  sessionLinkFallbackMs?: number | null;
  tray?: boolean;
  trayMiniChat?: boolean;
  link?: WindowLink;
  deepLinkScheme?: string;
  deferAutoUpdates?: boolean;
};

export type WindowSummary = { snapshot: TraySnapshot; badge: number };

export type WindowAction = "focus" | "hide" | "close" | "minimize" | "toggleMaximized" | "toggleFullScreen";

export type Listener = (event: DesktopEvent) => void;
export type HostAction = { type: "pairing"; link: string } | { type: "host"; hostId: string };
export type HostWindowTarget = {
  hostId?: string;
  url?: string;
  sessionId?: string;
  messageId?: string;
  workflowRun?: { runId: string; directory: string };
  trackerItem?: { url: string; directory?: string };
};

export type SupportedSetting = { supported: boolean; enabled: boolean };

export const MAIN = "main";
