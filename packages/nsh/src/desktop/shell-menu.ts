import { Menu } from "nsh/desktop";
import type { MenuItem } from "nsh/desktop";

import { openUrl } from "../host/open-url";
import { externalUrl } from "./external-url";
import type { MiniChatTarget } from "./hotkeys";
import { applicationMenu, normalizeMenuLocale, type MenuShortcuts } from "./menu";
import type { MenuLocale } from "./menu-labels.generated";
import { MAIN, type DesktopPlatform, type DesktopValue, type WindowAction } from "./shell-types";

const MINI_CHAT_ACTIONS = new Set(["new-session", "copy"]);

type ShellMenuHost = {
  platform: DesktopPlatform;
  linked: () => boolean;
  openMiniChat: ((target: MiniChatTarget) => void) | null;
  isMiniChat: (windowId: string) => boolean;
  target: () => string | null;
  emit: (windowId: string, event: string, detail?: DesktopValue) => void;
  emitAll: (event: string) => void;
  toPrimary: (event: string, detail: DesktopValue) => void;
  act: (windowId: string, action: WindowAction) => void;
  revealMainWindow: () => boolean;
  openAppWindow: () => void;
  restart: () => Promise<void>;
};

export class ShellMenu {
  locale: MenuLocale = "en";
  private shortcuts: MenuShortcuts = {};
  private offer: { offered: ReadonlySet<string>; appItems: readonly MenuItem[] } | null = null;
  private installed = false;
  private readonly closeTabTargets = new Set<string>();

  constructor(private readonly host: ShellMenuHost) {}

  setCloseTabTarget(windowId: string, active: boolean): void {
    if (active) this.closeTabTargets.add(windowId);
    else this.closeTabTargets.delete(windowId);
  }

  setShortcuts(next: MenuShortcuts): void {
    const changed = JSON.stringify(next) !== JSON.stringify(this.shortcuts);
    this.shortcuts = next;
    if (changed || !this.installed) this.install();
  }

  setOffer(offer: { offered: ReadonlySet<string>; appItems: readonly MenuItem[] }): void {
    this.offer = offer;
    if (this.installed) this.install();
  }

  setLocale(locale: string): void {
    this.locale = normalizeMenuLocale(locale);
    if (this.installed) this.install();
  }

  items(locale: string): MenuItem[] {
    return applicationMenu({
      platform: this.host.platform,
      locale,
      shortcuts: this.shortcuts,
      offered: this.offer?.offered,
      appItems: this.offer?.appItems,
      handlers: {
        action: (action) => this.menuAction(action),
        checkForUpdates: () => this.host.emitAll("openchamber:check-for-updates"),
        openMiniChat: () => this.showMiniChat(),
        newWindow: () => this.host.openAppWindow(),
        closeTabOrWindow: () => {
          const target = this.host.target();
          if (target && this.closeTabTargets.has(target)) this.host.emit(target, "openchamber:close-tab");
          else if (target) this.host.act(target, "close");
        },
        linuxWindow: this.host.platform === "linux" ? {
          minimize: () => this.actOnMenuTarget("minimize"),
          toggleMaximized: () => this.actOnMenuTarget("toggleMaximized"),
          toggleFullScreen: () => this.actOnMenuTarget("toggleFullScreen"),
        } : undefined,
        restart: () => void this.host.restart(),
        openExternal: (url) => void openUrl(externalUrl(url)),
      },
    });
  }

  private install(): void {
    if (this.host.linked()) return;
    this.installed = true;
    Menu.setApplicationMenu(this.items(this.locale));
  }

  private actOnMenuTarget(action: WindowAction): void {
    const target = this.host.target();
    if (target) this.host.act(target, action);
  }

  showMiniChat(): void {
    if (this.host.openMiniChat) this.host.openMiniChat({ directory: "" });
    else this.host.emit(this.host.target() ?? MAIN, "openchamber:open-mini-chat");
  }

  private menuAction(action: string): void {
    const target = this.host.target() ?? MAIN;
    if (action === "zoom-in" || action === "zoom-out" || action === "zoom-reset") {
      this.host.emit(target, "openchamber:zoom", action);
      return;
    }
    if (this.host.isMiniChat(target) && !MINI_CHAT_ACTIONS.has(action)) {
      this.host.revealMainWindow();
      this.host.toPrimary("openchamber:menu-action", action);
      return;
    }
    this.host.emit(target, "openchamber:menu-action", action);
  }
}
