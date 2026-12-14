import { GlobalShortcut, displays, focusedWindow, windows } from "nsh/desktop";
import type { WindowPlacement, WindowRef } from "nsh/desktop";
import { z } from "zod";

import { menuShortcut } from "./menu";
import { readFlag, readNumber, readText, writeFlag, writeText } from "./settings";

export const QUAKE_UNASSIGNED = "__unassigned__";
const DEFAULT_QUAKE_COMBO = "ctrl+`";
const MIN_QUAKE_HEIGHT = 0.2;

export type MiniChatTarget = { sessionId?: string; directory: string; projectId?: string };

export type HotkeyHost = {
  mainWindow(): WindowRef | null;
  openMiniChat: ((target: MiniChatTarget) => void) | null;
};

const storedCombo = (value: string | null) => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" || trimmed === QUAKE_UNASSIGNED ? null : trimmed;
};

export function quakeHeight(value: number | string): number {
  const parsed = z.coerce.number().refine(Number.isFinite).safeParse(value);
  if (!parsed.success) return 1;
  return Math.round(Math.min(1, Math.max(MIN_QUAKE_HEIGHT, parsed.data)) * 100) / 100;
}

export class DesktopHotkeys {
  private readonly host: HotkeyHost;
  private miniChatRegistered: string | null = null;
  private quakeRegistered: string | null = null;
  private quakePlacement: WindowPlacement | null = null;
  private quakeShown = false;

  constructor(host: HotkeyHost) {
    this.host = host;
  }

  async miniChatStatus() {
    return { supported: this.host.openMiniChat !== null, combo: storedCombo(await readText("miniChatShortcut")), active: this.miniChatRegistered !== null };
  }

  async setMiniChat(combo: string | null) {
    const next = storedCombo(combo);
    if (next !== null && menuShortcut(next) === null) return { ...(await this.miniChatStatus()), error: "unsupported-combo" };
    await writeText("miniChatShortcut", next);
    await this.apply();
    return this.miniChatStatus();
  }

  async quakeStatus() {
    const enabled = await readFlag("quakeMode");
    const raw = await readText("quakeShortcut");
    const unassigned = raw === QUAKE_UNASSIGNED;
    const stored = unassigned ? QUAKE_UNASSIGNED : storedCombo(raw);
    return {
      supported: true,
      enabled,
      combo: unassigned ? null : stored ?? (enabled ? DEFAULT_QUAKE_COMBO : null),
      storedCombo: stored,
      active: this.quakeRegistered !== null,
      heightFraction: quakeHeight(await readNumber("quakeHeight", 1)),
    };
  }

  async setQuakeEnabled(enabled: boolean) {
    await writeFlag("quakeMode", enabled);
    if (!enabled) this.leaveQuake();
    await this.apply();
    return this.quakeStatus();
  }

  async setQuakeShortcut(combo: string | null) {
    if (combo === QUAKE_UNASSIGNED) {
      await writeText("quakeShortcut", QUAKE_UNASSIGNED);
      await this.apply();
      return this.quakeStatus();
    }
    const next = storedCombo(combo);
    if (next !== null && menuShortcut(next) === null) return { ...(await this.quakeStatus()), error: "unsupported-combo" };
    await writeText("quakeShortcut", next);
    await this.apply();
    return this.quakeStatus();
  }

  async setQuakeHeight(fraction: number) {
    await writeText("quakeHeight", String(quakeHeight(fraction)));
    if (this.quakeShown) await this.showQuake();
    return this.quakeStatus();
  }

  async apply(): Promise<void> {
    for (const registered of [this.quakeRegistered, this.miniChatRegistered]) {
      if (registered) GlobalShortcut.unregister(registered);
    }
    this.quakeRegistered = null;
    this.miniChatRegistered = null;
    const quake = await this.quakeStatus();
    const quakeKey = quake.enabled && quake.combo ? menuShortcut(quake.combo) : null;
    if (quakeKey && (await GlobalShortcut.register(quakeKey, () => void this.toggleQuake()))) this.quakeRegistered = quakeKey;
    const mini = await this.miniChatStatus();
    const miniKey = mini.supported && mini.combo ? menuShortcut(mini.combo) : null;
    if (miniKey && miniKey !== this.quakeRegistered && (await GlobalShortcut.register(miniKey, () => this.toggleMiniChat()))) {
      this.miniChatRegistered = miniKey;
    }
  }

  dispose(): void {
    GlobalShortcut.unregisterAll();
    this.leaveQuake();
  }

  private toggleMiniChat(): void {
    const miniChats = windows().filter((window) => window.id.startsWith("mini-chat"));
    const focused = focusedWindow();
    if (focused && miniChats.includes(focused)) {
      focused.hide();
      return;
    }
    const last = miniChats.at(-1);
    if (last) {
      last.focus();
      return;
    }
    this.host.openMiniChat?.({ directory: "" });
  }

  private async toggleQuake(): Promise<void> {
    const main = this.host.mainWindow();
    if (!main) return;
    const state = main.state();
    if (this.quakeShown && state?.visible && !state.minimized && state.focused) {
      main.hide();
      this.quakeShown = false;
      return;
    }
    await this.showQuake();
  }

  hideMainOnClose(): boolean {
    const window = this.host.mainWindow();
    if (!window || this.quakeRegistered === null) return false;
    if (this.quakeShown) {
      window.set({ level: "normal" });
      if (this.quakePlacement) window.setPlacement(this.quakePlacement);
      this.quakeShown = false;
      this.quakePlacement = null;
    }
    window.hide();
    return true;
  }

  private async showQuake(): Promise<void> {
    const main = this.host.mainWindow();
    if (!main) return;
    const state = main.state();
    if (!this.quakePlacement && state) this.quakePlacement = state.placement;
    const display = state?.display ?? displays().find((entry) => entry.primary) ?? null;
    if (!display) return;
    const area = display.visibleBounds;
    const fraction = quakeHeight(await readNumber("quakeHeight", 1));
    main.setMode("normal");
    main.set({ level: "floating" });
    main.setBounds({ origin: area.origin, size: { width: area.size.width, height: Math.max(1, Math.round(area.size.height * fraction)) } });
    main.focus();
    this.quakeShown = true;
  }

  private leaveQuake(): void {
    const main = this.host.mainWindow();
    if (!main || !this.quakeShown) return;
    main.set({ level: "normal" });
    if (this.quakePlacement) main.setPlacement(this.quakePlacement);
    main.show();
    this.quakeShown = false;
    this.quakePlacement = null;
  }
}
