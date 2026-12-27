import {
  INSTALL_LINK_TYPES,
  installLinkEvent,
  installLinkUrl,
  NOTIFICATION_LINK_TYPE,
  parseDeepLink,
  readDeepLinkQueryParam,
  runtimeKeyForDeepLinkHost,
  sessionDeepLinkTarget,
  sessionLinkForNotification,
  workflowRunLinkTarget,
  type DeepLink,
  type SessionLinkTarget,
  type WorkflowRunTarget,
} from "./links";
import type { ShellHostLinks } from "./shell-host-links";
import type { DesktopValue } from "./shell-types";

const HOST_LINK_TYPES: ReadonlySet<string> = new Set(["connect", "host"]);
const LAUNCH_LINK_DELAY_MS = 400;

type ShellLinksHost = {
  fallbackMs: number | null | undefined;
  hostLinks: ShellHostLinks;
  primaryId: () => string | null;
  revealMainWindow: () => boolean;
  emitAll: (event: string, detail: DesktopValue) => void;
  toPrimary: (event: string, detail?: DesktopValue) => void;
  openServerNotification: (id: string) => Promise<void>;
};

export class ShellLinks {
  private readonly pendingLinks: DeepLink[] = [];
  private sessionLinksAsked = false;
  private sessionLinkTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingWorkflowRun: { target: WorkflowRunTarget; at: number } | null = null;

  constructor(private readonly host: ShellLinksHost) {}

  mainWindowLoaded(): void {
    if (this.pendingLinks.some((link) => HOST_LINK_TYPES.has(link.type))) {
      setTimeout(() => {
        for (const link of this.takePending(({ type }) => HOST_LINK_TYPES.has(type))) this.dispatchLink(link);
      }, LAUNCH_LINK_DELAY_MS);
    }
    if (this.sessionLinksAsked || this.sessionLinkTimer || this.host.fallbackMs === null) return;
    this.sessionLinkTimer = setTimeout(() => {
      this.sessionLinkTimer = null;
      this.sessionLinksAsked = true;
      this.flushPendingLinks();
    }, this.host.fallbackMs ?? 10_000);
  }

  dispose(): void {
    if (this.sessionLinkTimer) clearTimeout(this.sessionLinkTimer);
  }

  windowsGone(): void {
    this.sessionLinksAsked = false;
  }

  open(urls: readonly string[]): void {
    for (const raw of urls) {
      const link = parseDeepLink(raw);
      if (!link) continue;
      const waitsForUi = link.type === "session" || INSTALL_LINK_TYPES.has(link.type);
      if (this.host.primaryId() && (!waitsForUi || this.sessionLinksAsked)) this.dispatchLink(link);
      else this.pendingLinks.push(link);
    }
    if (!this.host.primaryId()) this.host.revealMainWindow();
  }

  takeSessionLinks(): SessionLinkTarget[] {
    if (this.sessionLinkTimer) clearTimeout(this.sessionLinkTimer);
    this.sessionLinkTimer = null;
    this.sessionLinksAsked = true;
    const taken = this.takePending((link) => link.type === "session" && Boolean(link.value)).map(sessionDeepLinkTarget);
    this.flushPendingLinks();
    return taken;
  }

  takeWorkflowRun(): WorkflowRunTarget | null {
    const held = this.pendingWorkflowRun;
    this.pendingWorkflowRun = null;
    return held && Date.now() - held.at < 60_000 ? held.target : null;
  }

  takeInstalls(type: "extensions" | "themes"): string[] {
    return this.takePending((link) => link.type === type).flatMap((link) => installLinkUrl(link) ?? []);
  }

  private takePending(matches: (link: DeepLink) => boolean): DeepLink[] {
    const taken = this.pendingLinks.filter(matches);
    const kept = this.pendingLinks.filter((link) => !matches(link));
    this.pendingLinks.splice(0, this.pendingLinks.length, ...kept);
    return taken;
  }

  private flushPendingLinks(): void {
    for (const link of this.pendingLinks.splice(0)) this.dispatchLink(link);
  }

  private dispatchLink(link: DeepLink): void {
    if (link.type === "focus") {
      this.host.revealMainWindow();
      this.host.emitAll("openchamber:deep-link-focus", { reason: link.value || null });
      return;
    }
    if (link.type === "session" && link.value) {
      this.host.revealMainWindow();
      this.host.toPrimary("openchamber:open-session", sessionDeepLinkTarget(link));
      return;
    }
    if (link.type === NOTIFICATION_LINK_TYPE) {
      const sessionId = readDeepLinkQueryParam(link.raw, "session");
      this.host.revealMainWindow();
      if (sessionId) {
        this.open([sessionLinkForNotification({
          sessionId,
          runtimeKey: runtimeKeyForDeepLinkHost(readDeepLinkQueryParam(link.raw, "host")),
          messageId: readDeepLinkQueryParam(link.raw, "message"),
        })]);
      } else if (link.value) {
        void this.host.openServerNotification(link.value);
      }
      return;
    }
    if (link.type === "connect") {
      void this.host.hostLinks.confirmPairing(link.raw);
      return;
    }
    if (link.type === "host" && link.value) {
      this.host.hostLinks.queueHostSwitch(link.value.trim());
      return;
    }
    if (link.type === "workflow-run") {
      const target = workflowRunLinkTarget(link);
      if (!target) return;
      this.pendingWorkflowRun = { target, at: Date.now() };
      this.host.revealMainWindow();
      this.host.toPrimary("openchamber:workflow-run-waiting");
      return;
    }
    if (INSTALL_LINK_TYPES.has(link.type)) {
      const url = installLinkUrl(link);
      if (!url) return;
      this.host.revealMainWindow();
      this.host.toPrimary(installLinkEvent(link.type), { url });
      return;
    }
    console.warn(`[desktop] deep link not handled in this build: ${link.type}`);
  }
}
