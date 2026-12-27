import { BrowserNative, DesktopOpenIn, DesktopSsh } from "openchamber-native";
import { z } from "zod";

import { browserAuthRequestSchema, browserOpenTabSchema } from "./browser";
import type { DesktopValue } from "./shell";

const BROWSER_SIGN_IN_TIMEOUT_MS = 5 * 60_000;
const jsonValue = z.json();

export class NativeEvents {
  private readonly emit: (event: string, detail: DesktopValue) => void;

  constructor(emit: (event: string, detail: DesktopValue) => void) {
    this.emit = emit;
  }

  relayBrowser(): void {
    void this.relaySignIns();
    void this.relayTabs();
  }

  private appsRefresh: Promise<void> | null = null;

  refreshInstalledApps(apps: readonly string[]): void {
    this.appsRefresh ??= DesktopOpenIn.refreshApps(JSON.stringify(apps))
      .then((found) => this.emit("openchamber:installed-apps-updated", jsonValue.parse(JSON.parse(found))))
      .catch((error: Error) => console.warn(`[desktop] app discovery failed: ${error.message}`))
      .finally(() => {
        this.appsRefresh = null;
      });
  }

  private async relayTabs(): Promise<void> {
    for (;;) {
      const request = browserOpenTabSchema.safeParse(JSON.parse(await BrowserNative.nextOpenTabRequest()));
      if (request.success) this.emit("openchamber:browser-panel-open-tab", request.data);
    }
  }

  private async relaySignIns(): Promise<void> {
    for (;;) {
      const request = browserAuthRequestSchema.safeParse(JSON.parse(await BrowserNative.nextAuthRequest()));
      if (!request.success) continue;
      this.emit("openchamber:browser-panel-auth-request", request.data);
      const { requestId } = request.data;
      setTimeout(() => void BrowserNative.respondAuth(requestId, null, null).catch(() => false), BROWSER_SIGN_IN_TIMEOUT_MS);
    }
  }

  private readonly sshWatches = new Map<string, object>();

  watchSsh(id: string): void {
    const watch = {};
    this.sshWatches.set(id, watch);
    let last = "";
    const statusSchema = z.array(z.looseObject({ phase: z.string() }));
    const tick = () => {
      if (this.sshWatches.get(id) !== watch) return;
      const list = statusSchema.safeParse(JSON.parse(DesktopSsh.status(id)));
      const status = list.success ? list.data[0] : undefined;
      if (status) {
        const key = JSON.stringify({ ...status, updatedAtMs: 0 });
        if (key !== last) {
          last = key;
          this.emit("openchamber:ssh-instance-status", jsonValue.parse(status));
        }
        if (status.phase === "error" || status.phase === "idle") {
          this.sshWatches.delete(id);
          return;
        }
      }
      setTimeout(tick, status?.phase === "ready" ? 10_000 : 1_000);
    };
    tick();
  }
}
