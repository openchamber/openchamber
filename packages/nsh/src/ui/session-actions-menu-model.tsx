import { platform, Text, type JSX } from "nsh";

import type { ShortcutDisplayPlatform } from "@/lib/shortcuts/combo";

import { Icon, type IconName } from "./icon";

export type SessionWorktreeMenuTargetItem = { path: string; label: string; primary: boolean; current: boolean; disabled: boolean; move: () => void };

export type SessionWorktreeMenu = {
  disabled: boolean;
  targets: readonly SessionWorktreeMenuTargetItem[];
  loadFailed: boolean;
  showNewWorktreeAction: boolean;
  onOpenChange: (open: boolean) => void;
  moveToNew: () => void;
};
export type SessionWarming = { enabled: boolean; warmed: boolean; setWarm: (warm: boolean) => Promise<void> };
export type OpenTarget = { key: string; icon: () => JSX.Element; label: string; targetLabel: string; hint: string; disabled: boolean; run: () => void };

export const MENU_ICON_CLASS = "me-1 size-3.5";
export const SHORTCUT_PLATFORM: ShortcutDisplayPlatform = platform.os === "macos" || platform.os === "ios" ? "macos" : platform.os === "windows" ? "windows" : "other";

export function MenuIcon(props: { name: IconName; destructive?: boolean }) {
  return <Icon name={props.name} class={`${MENU_ICON_CLASS} ${props.destructive ? "text-destructive" : "text-muted-foreground"}`} />;
}

export function ItemLabel(props: { text: string; class?: string }) {
  return <Text class={`min-w-0 flex-1 truncate ${props.class ?? ""}`}>{props.text}</Text>;
}
