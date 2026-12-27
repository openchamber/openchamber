import { Storage, appInfo } from "nsh";
import { checkForUpdate, downloadUpdate, installAndRestart, installOnQuit, shellInfo } from "nsh/updater";
import type { AppUpdate } from "nsh/updater";

import type { DesktopValue } from "./shell";

export type UpdateChannel = "stable" | "canary";

const CHANNEL_KEY = "openchamber.desktop.updateChannel";
const AUTO_UPDATE_KEY = "openchamber.desktop.autoUpdate";
const AUTO_CHECK_DELAY_MS = 30_000;
const AUTO_CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

const isChannel = (value: string | null): value is UpdateChannel => value === "stable" || value === "canary";

export type UpdaterEvents = {
  progress(detail: DesktopValue): void;
  downloaded(version: string): void;
};

export class DesktopUpdater {
  private readonly events: UpdaterEvents;
  private found: AppUpdate | null = null;
  private downloadedVersion: string | null = null;
  private downloading: Promise<void> | null = null;
  private installing: Promise<void> | null = null;
  private autoTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(events: UpdaterEvents) {
    this.events = events;
  }

  supported(): boolean {
    return shellInfo().version != null;
  }

  currentVersion(): string {
    return appInfo().version ?? "";
  }

  async channel(): Promise<UpdateChannel> {
    const stored = await Storage.getItem(CHANNEL_KEY);
    if (isChannel(stored)) return stored;
    return /-canary\./.test(this.currentVersion()) ? "canary" : "stable";
  }

  async setChannel(channel: UpdateChannel): Promise<UpdateChannel> {
    await Storage.setItem(CHANNEL_KEY, channel);
    this.found = null;
    return channel;
  }

  async autoUpdate(): Promise<boolean> {
    return (await Storage.getItem(AUTO_UPDATE_KEY)) !== "false";
  }

  async setAutoUpdate(enabled: boolean): Promise<boolean> {
    await Storage.setItem(AUTO_UPDATE_KEY, enabled ? "true" : "false");
    if (enabled) this.scheduleAutoCheck(0);
    else this.stopAutoCheck();
    return enabled;
  }

  async check(locale: string | null): Promise<DesktopValue> {
    if (!this.supported()) throw new Error("Updates are not available in this build");
    const channel = await this.channel();
    const update = await checkForUpdate({ channel: channel === "canary" ? "canary" : null, locale });
    this.found = update;
    const currentVersion = this.currentVersion();
    if (!update) return { available: false, downloaded: false, currentVersion, version: null, body: null, date: null };
    const offered = {
      available: true,
      downloaded: this.downloadedVersion === update.version,
      currentVersion,
      version: update.version,
      body: update.notes ?? null,
      date: null,
      downloadUrl: update.url,
    };
    return update.canInstall ? offered : { ...offered, installBlocked: "manual-install" };
  }

  async download(): Promise<void> {
    if (!this.found) throw new Error("No update to download: check for updates first");
    if (!this.found.canInstall) throw new Error("This installation cannot update itself");
    const version = this.found.version;
    if (this.downloadedVersion === version) return;
    this.downloading ??= (async () => {
      this.events.progress({ event: "Started", data: { contentLength: null } });
      await downloadUpdate((progress) => {
        this.events.progress({ event: "Progress", data: { downloaded: progress.received, total: progress.total ?? null } });
      });
      await installOnQuit();
      this.downloadedVersion = version;
      this.events.progress({ event: "Finished", data: {} });
      this.events.downloaded(version);
    })().finally(() => {
      this.downloading = null;
    });
    await this.downloading;
  }

  downloadedRelease(): string | null {
    return this.downloadedVersion;
  }

  hasDownloaded(): boolean {
    return this.downloadedVersion !== null;
  }

  async installAndRestart(): Promise<void> {
    this.installing ??= installAndRestart().finally(() => { this.installing = null; });
    await this.installing;
  }

  startAutoUpdates(): void {
    if (!this.supported()) return;
    void this.autoUpdate().then((enabled) => {
      if (enabled) this.scheduleAutoCheck(AUTO_CHECK_DELAY_MS);
    });
  }

  private scheduleAutoCheck(delay: number): void {
    this.stopAutoCheck();
    this.autoTimer = setTimeout(() => void this.autoCheck(), delay);
  }

  private stopAutoCheck(): void {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
  }

  private async autoCheck(): Promise<void> {
    try {
      if (!(await this.autoUpdate())) return;
      await this.check(null);
      if (this.found?.canInstall) await this.download();
    } catch (error) {
      console.warn("[desktop] automatic update check failed", error);
    } finally {
      if (await this.autoUpdate()) this.scheduleAutoCheck(AUTO_CHECK_EVERY_MS);
    }
  }
}
