import { platform } from "nsh";
import { Data, type PermissionAsk } from "openchamber-native";
import { describeSavePatterns, canSavePermission } from "@/components/chat/permissionSummary";
import { formatPathForDisplay } from "@/lib/directoryDisplay";
import type { PermissionRequest } from "@/lib/opencode/model";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useUIStore } from "@/stores/useUIStore";
import { filesystemHome } from "../../sources/filesystem-home";
import { permissions as asks } from "../../sources/native-signals";
import { t } from "../../lib/i18n";
import { chatActionUnavailable } from "../../app/connection/action-availability";
import { select } from "../../state/bind";
import type { PermissionShortcutHints } from "../../ui/permission-card";

export type PermissionReply = "once" | "always" | "reject";
export type PermissionActionsState = {
  disabled: boolean;
  responding: boolean;
  offlineLabel: string | null;
  always: { label: string; full?: string } | null;
  shortcuts: Record<PermissionReply, string>;
  respond: (reply: PermissionReply, note?: string) => Promise<void>;
};

export function livePermissionShortcuts() {
  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const shortcut = (action: string) => formatShortcutOnPlatform(getEffectiveShortcutCombo(action, overrides()), "",
    platform.os === "macos" ? "macos" : platform.os === "windows" ? "windows" : "other");
  return (action: string, save: readonly string[]) => ({
    once: shortcut("permission_allow_once"), reject: shortcut("permission_deny"),
    always: describeSavePatterns(action, [...save]).length ? "" : shortcut("permission_allow_always"),
  } satisfies Record<PermissionReply, string>);
}

export function livePermissionHints() {
  const shortcutsOf = livePermissionShortcuts();
  return (permission: PermissionRequest): PermissionShortcutHints => {
    const { once, always, reject } = shortcutsOf(permission.action, permission.save ?? []);
    return { permission_allow_once: once, permission_allow_always: always, permission_deny: reject };
  };
}

export function livePermissionActions(source: () => { items: readonly PermissionAsk[] } = asks) {
  const shortcutsOf = livePermissionShortcuts();
  return (session: string, id: string): PermissionActionsState | null => {
    const ask = source().items.find((item) => item.session === session && item.id === id);
    if (!ask) return null;
    const offline = chatActionUnavailable();
    const patterns = describeSavePatterns(ask.action, ask.save).map((pattern) => formatPathForDisplay(pattern, filesystemHome()?.home));
    const label = (patterns: string) => t("chat.permissionCard.alwaysAllowPatterns", { patterns });
    const always = !canSavePermission(ask.save) ? null : patterns.length ? {
      label: label(patterns.slice(0, 2).join(", ") + (patterns.length > 2 ? "..." : "")),
      full: label(patterns.join(", ")),
    } : { label: t("chat.permissionCard.alwaysAllow") };
    return {
      disabled: ask.responding || offline,
      responding: ask.responding,
      offlineLabel: offline ? t("connection.unavailable.reconnectToSubmit") : null,
      always,
      shortcuts: shortcutsOf(ask.action, ask.save),
      respond: (reply, note) => Data.respondPermission(session, id, reply, note),
    };
  };
}

export const pendingPermissions = asks;
