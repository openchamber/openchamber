import { AlertDialog } from "nsh/base";
import { Application } from "nsh/desktop";
import { DesktopSsh, QuitSignal } from "openchamber-native";

import type { DesktopHotkeys } from "./hotkeys";
import type { IdleUpdateQueue } from "./idle-update";
import type { KeepAwakeControl } from "./keep-awake";
import { desktopCleanupDeadline, flushDesktopState } from "./persistence";
import type { DesktopServerLink } from "./server";
import type { DesktopPlatform } from "./shell-types";
import type { DesktopUpdater } from "./updater";

type ShellQuitHost = {
  platform: DesktopPlatform;
  updater: Pick<DesktopUpdater, "hasDownloaded">;
  server: Pick<DesktopServerLink, "end" | "quitRisk" | "stopOnQuit">;
  idleUpdate: Pick<IdleUpdateQueue, "stop">;
  hotkeys: Pick<DesktopHotkeys, "dispose">;
  keepAwake: Pick<KeepAwakeControl, "dispose">;
  flushOthers: () => Promise<void>;
  revealMainWindow: () => boolean;
  quitting: (now: boolean) => void;
};

export class ShellQuit {
  private pendingRequest: Promise<boolean> | null = null;
  private preparation: Promise<void> | null = null;
  private signalled = false;
  private leaving: Promise<void> | null = null;
  private aborted = new AbortController();
  private readonly downloads = new Set<Promise<unknown>>();

  constructor(private readonly host: ShellQuitHost) {}

  get signal(): AbortSignal {
    return this.aborted.signal;
  }

  get preparing(): boolean {
    return this.preparation !== null;
  }

  trackDownload<T>(download: Promise<T>): Promise<T> {
    this.downloads.add(download);
    return download.finally(() => this.downloads.delete(download));
  }

  async flush(): Promise<void> {
    this.stopWork();
    await flushDesktopState();
    await desktopCleanupDeadline(Promise.allSettled(this.downloads));
  }

  private stopWork(): void {
    if (this.aborted.signal.aborted) return;
    this.aborted.abort();
    this.host.quitting(true);
  }

  prepare(updatePending: boolean): Promise<void> {
    this.preparation ??= Promise.resolve().then(async () => {
      this.host.idleUpdate.stop();
      this.host.hotkeys.dispose();
      this.stopWork();
      try {
        this.host.keepAwake.dispose();
      } catch (error) {
        console.warn("[desktop] could not release keep-awake:", error);
      }
      await this.host.flushOthers();
      await flushDesktopState().catch((error) => console.warn("[desktop] could not flush desktop state:", error));
      await Promise.allSettled([
        desktopCleanupDeadline(Promise.allSettled(this.downloads)),
        this.host.server.end(updatePending),
        DesktopSsh.shutdownAll(),
      ]);
    });
    return this.preparation;
  }

  async followSignals(): Promise<void> {
    await QuitSignal.first();
    this.signalled = true;
    if (!this.preparation) await this.leave();
  }

  installFailed(): void {
    if (this.leaving || !this.preparation) return;
    this.preparation = null;
    this.aborted = new AbortController();
    this.host.quitting(false);
    if (this.signalled) void this.leave();
  }

  private leave(): Promise<void> {
    this.leaving ??= this.prepare(false)
      .catch((error) => console.warn("[desktop] could not prepare to quit:", error))
      .then(() => {
        QuitSignal.keepVersion();
        Application.quit();
      });
    return this.leaving;
  }

  request(stopServer: boolean, confirm: boolean): Promise<boolean> {
    if (this.preparation || this.pendingRequest) return Promise.resolve(false);
    this.pendingRequest = this.confirmQuit(stopServer, confirm).finally(() => { this.pendingRequest = null; });
    return this.pendingRequest;
  }

  private async confirmQuit(stopServer: boolean, confirm: boolean): Promise<boolean> {
    const updatePending = this.host.updater.hasDownloaded();
    try {
      const risk = confirm && (stopServer || this.host.platform === "macos")
        ? await this.host.server.quitRisk(stopServer, updatePending)
        : null;
      if (risk) {
        this.host.revealMainWindow();
        const answer = await AlertDialog.show({
          title: "Quit OpenChamber?",
          description: risk,
          actions: [
            { id: "cancel", label: "Cancel", role: "cancel" },
            { id: "quit", label: "Quit", role: "destructive" },
          ],
          closeOnEscape: true,
        });
        if (answer.action !== "quit") {
          Application.cancelQuitRequest();
          return false;
        }
      }
    } catch (error) {
      Application.cancelQuitRequest();
      console.warn("[desktop] could not confirm quit:", error);
      return false;
    }
    if (stopServer) this.host.server.stopOnQuit();
    try {
      await this.prepare(this.host.updater.hasDownloaded());
    } finally {
      Application.quit();
    }
    return true;
  }
}
