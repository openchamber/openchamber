import type { MenuItem, MenuRole } from "nsh/desktop";
import { z } from "zod";

import { t as translate } from "../lib/i18n";
import { MENU_LABELS, type MenuLabelKey, type MenuLocale } from "./menu-labels.generated";

export const GITHUB_BUG_REPORT_URL = "https://github.com/openchamber/openchamber/issues/new?template=bug_report.yml";
export const GITHUB_FEATURE_REQUEST_URL = "https://github.com/openchamber/openchamber/issues/new?template=feature_request.yml";
export const DISCORD_INVITE_URL = "https://discord.gg/ZYRSdnwwKA";

const MENU_SHORTCUT_IDS = new Set([
  "new_window", "open_git_panel", "previous_project", "next_project", "show_diagnostics",
  "toggle_developer_tools", "toggle_memory_debug", "zoom_in", "zoom_out", "zoom_reset",
]);

export type MenuShortcuts = Readonly<Record<string, string>>;

type ActionItem = Exclude<MenuItem, { type: "separator" }>;

const MODIFIERS = new Map(Object.entries({
  mod: "mod", ctrl: "ctrl", control: "ctrl", shift: "shift", alt: "alt", option: "alt",
  meta: "cmd", cmd: "cmd", command: "cmd", super: "cmd", win: "cmd",
}));
const KEYS = new Map(Object.entries({
  arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right", space: "space", tab: "tab",
  escape: "escape", backspace: "backspace", delete: "delete", insert: "insert", home: "home", end: "end",
  pageup: "pageup", pagedown: "pagedown", comma: ",", period: ".", plus: "plus", minus: "minus", enter: "enter",
  "/": "/", ";": ";", "'": "'", "[": "[", "]": "]", "\\": "\\", "`": "`", "=": "plus", "-": "minus",
}));
const GRABBING = new Set(["mod", "ctrl", "alt", "cmd"]);

export function menuShortcut(combo: string): string | null {
  const trimmed = combo.trim();
  if (!trimmed || trimmed === "__unassigned__" || /\s/.test(trimmed)) return null;
  const modifiers: string[] = [];
  let key: string | null = null;
  for (const part of trimmed.toLowerCase().split("+").map((value) => value.trim()).filter(Boolean)) {
    const modifier = MODIFIERS.get(part);
    if (modifier) {
      if (!modifiers.includes(modifier)) modifiers.push(modifier);
      continue;
    }
    if (key !== null) return null;
    key = part;
  }
  if (key === null) return null;
  const mapped = /^[a-z0-9]$/.test(key) || /^f([1-9]|1\d|2[0-4])$/.test(key) ? key : KEYS.get(key);
  if (!mapped) return null;
  if (!/^f\d+$/.test(mapped) && !modifiers.some((modifier) => GRABBING.has(modifier))) return null;
  return [...modifiers, mapped].join("+");
}

export const menuShortcutsSchema = z.record(z.string(), z.unknown()).catch({}).transform((value): MenuShortcuts => Object.fromEntries(
  Object.entries(value).flatMap(([id, combo]): [string, string][] => {
    const parsed = z.string().safeParse(combo);
    return MENU_SHORTCUT_IDS.has(id) && parsed.success ? [[id, parsed.data]] : [];
  }),
));

const isMenuLocale = (locale: string): locale is MenuLocale => Object.hasOwn(MENU_LABELS, locale);

export function normalizeMenuLocale(locale: string): MenuLocale {
  return isMenuLocale(locale) ? locale : "en";
}

export interface MenuHandlers {
  action(action: string): void;
  checkForUpdates(): void;
  openMiniChat(): void;
  newWindow(): void;
  closeTabOrWindow(): void;
  linuxWindow?: { toggleFullScreen(): void; minimize(): void; toggleMaximized(): void };
  restart(): void;
  openExternal(url: string): void;
}

export interface MenuOptions {
  platform: "macos" | "windows" | "linux";
  locale: string;
  shortcuts: MenuShortcuts;
  handlers: MenuHandlers;
  offered?: ReadonlySet<string>;
  appItems?: readonly MenuItem[];
}

function tidy(items: readonly (MenuItem | false)[]): MenuItem[] {
  const kept: MenuItem[] = [];
  for (const item of items) {
    if (item === false) continue;
    if ("type" in item) {
      const last = kept.at(-1);
      if (last && !("type" in last)) kept.push(item);
      continue;
    }
    if (item.submenu) {
      const submenu = tidy(item.submenu.filter((entry): entry is MenuItem | false => entry !== null && entry !== undefined));
      if (submenu.length > 0) kept.push({ ...item, submenu });
      continue;
    }
    kept.push(item);
  }
  for (let last = kept.at(-1); last && "type" in last; last = kept.at(-1)) kept.pop();
  return kept;
}

export function applicationMenu({ platform, locale, shortcuts, handlers, offered, appItems = [] }: MenuOptions): MenuItem[] {
  const language = normalizeMenuLocale(locale);
  const labels: Record<MenuLabelKey, string> = MENU_LABELS[language];
  const t = (key: MenuLabelKey) => labels[key];
  const role = (value: MenuRole, key: MenuLabelKey): ActionItem => (language === "en" ? { role: value } : { role: value, label: t(key) });
  const key = (id: string, fallback: string) => {
    const combo = shortcuts[id];
    return combo === undefined ? fallback : menuShortcut(combo) ?? undefined;
  };
  const shown = (action: string) => !offered || offered.has(action);
  const act = (label: MenuLabelKey, action: string, shortcut?: string): ActionItem | false => shown(action) && { label: t(label), shortcut, onSelect: () => handlers.action(action) };
  const addSelectionToChat = act("addSelectionToChat", "add-selection-to-chat");
  const mac = platform === "macos";
  const linuxWindow = platform === "linux" ? handlers.linuxWindow : undefined;
  const separator: MenuItem = { type: "separator" };

  const appMenu: MenuItem = {
    label: t("app.name"),
    submenu: [
      act("about", "about"),
      shown("check-for-updates") && { label: t("checkForUpdates"), onSelect: handlers.checkForUpdates },
      separator,
      ...appItems,
      appItems.length > 0 && separator,
      act("settings", "settings", "mod+,"),
      { label: t("restart"), onSelect: handlers.restart },
      act("commandPalette", "command-palette", "mod+p"),
      separator,
      mac && role("hide", "hide"),
      mac && role("hideOthers", "hideOthers"),
      mac && separator,
      role("quit", "quit"),
    ],
  };
  const fileMenu: MenuItem = {
    label: t("file"),
    submenu: [
      shown("new-window") && { label: t("newWindow"), shortcut: key("new_window", "mod+shift+alt+n"), onSelect: handlers.newWindow },
      separator,
      act("newSession", "new-session", "mod+n"),
      act("newWorktree", "new-worktree-session", "mod+shift+n"),
      mac && shown("new-mini-chat") && { label: t("newMiniChat"), shortcut: "mod+alt+n", onSelect: handlers.openMiniChat },
      separator,
      act("addWorkspace", "change-workspace"),
      separator,
      mac ? { label: t("close"), shortcut: "mod+w", onSelect: handlers.closeTabOrWindow } : role("quit", "quit"),
    ],
  };
  const editMenu: MenuItem = {
    label: t("edit"),
    submenu: [
      role("undo", "undo"),
      role("redo", "redo"),
      separator,
      role("cut", "cut"),
      role("copy", "copy"),
      addSelectionToChat && { ...addSelectionToChat, when: "notEditing" },
      role("paste", "paste"),
      role("selectAll", "selectAll"),
    ],
  };
  const viewMenu: MenuItem = {
    label: t("view"),
    submenu: [
      act("toggleRightSidebar", "toggle-right-sidebar", "mod+b"),
      act("openGitSidebar", "open-right-sidebar-git", key("open_git_panel", "mod+shift+g")),
      act("openFilesSidebar", "open-right-sidebar-files"),
      separator,
      act("toggleTerminalDock", "toggle-terminal", "mod+j"),
      act("toggleContextPanelExpanded", "toggle-context-panel-expanded", "mod+shift+f"),
      separator,
      act("lightTheme", "theme-light"),
      act("darkTheme", "theme-dark"),
      act("systemTheme", "theme-system"),
      separator,
      act("toggleSessionSidebar", "toggle-sidebar", "mod+alt+l"),
      act("toggleMemoryDebug", "toggle-memory-debug", key("toggle_memory_debug", "mod+shift+d")),
      separator,
      linuxWindow
        ? { label: t("toggleFullScreen"), shortcut: "f11", onSelect: linuxWindow.toggleFullScreen }
        : { ...role("toggleFullScreen", "toggleFullScreen"), shortcut: mac ? "ctrl+mod+f" : "f11" },
    ],
  };
  const goMenu: MenuItem | false = !mac && {
    label: t("go"),
    submenu: [
      act("back", "go-back", "ctrl+["),
      act("forward", "go-forward", "ctrl+]"),
      separator,
      act("previousSession", "previous-session"),
      act("nextSession", "next-session"),
      separator,
      act("previousProject", "previous-project", key("previous_project", "ctrl+alt+up")),
      act("nextProject", "next-project", key("next_project", "ctrl+alt+down")),
    ],
  };
  const windowMenu: MenuItem = {
    label: t("window"),
    submenu: [
      linuxWindow ? { label: t("minimize"), onSelect: linuxWindow.minimize } : role("minimize", "minimize"),
      linuxWindow !== undefined && { label: translate("header.windowControls.maximize"), onSelect: linuxWindow.toggleMaximized },
      mac && role("zoom", "zoom"),
      mac && separator,
      act("zoomIn", "zoom-in", key("zoom_in", "mod+plus")),
      act("zoomOut", "zoom-out", key("zoom_out", "mod+minus")),
      act("resetZoom", "zoom-reset", key("zoom_reset", "mod+0")),
      !mac && !linuxWindow && role("toggleFullScreen", "toggleFullScreen"),
      separator,
      { label: t("close"), shortcut: "mod+w", onSelect: handlers.closeTabOrWindow },
    ],
  };
  const helpMenu: MenuItem = {
    label: t("help"),
    submenu: [
      act("keyboardShortcuts", "help-dialog", "mod+."),
      act("showDiagnostics", "download-logs", key("show_diagnostics", "mod+shift+l")),
      separator,
      { label: t("reportABug"), onSelect: () => handlers.openExternal(GITHUB_BUG_REPORT_URL) },
      { label: t("suggestFeature"), onSelect: () => handlers.openExternal(GITHUB_FEATURE_REQUEST_URL) },
      separator,
      { label: t("joinDiscord"), onSelect: () => handlers.openExternal(DISCORD_INVITE_URL) },
    ],
  };
  const menus: (MenuItem | false)[] = [appMenu, fileMenu, editMenu, viewMenu, goMenu, windowMenu, helpMenu];
  return offered ? tidy(menus) : menus.filter((item): item is MenuItem => item !== false);
}
