import { effect, signal } from "nsh";

import type { RecoveryVariant, ServerUpdateState } from "@/components/onboarding/DesktopConnectionRecovery";
import { resolveRecoveryNextStep } from "@/components/onboarding/desktopRecoveryRouting";
import { redactSensitiveUrl } from "@/lib/desktopHosts";
import type { desktopHostsGet, desktopHostsSet, desktopHostUpdateServer, waitForDesktopHostUpdated } from "@/lib/desktopHosts";

import { DesktopConnectionRecovery } from "./desktop-connection-recovery";
import { RemoteConnectionForm } from "./remote-connection-form";

export type RecoveryDesktopHosts = {
  desktopHostsGet: typeof desktopHostsGet;
  desktopHostsSet: typeof desktopHostsSet;
  desktopHostUpdateServer: typeof desktopHostUpdateServer;
  waitForDesktopHostUpdated: (hostId: string) => ReturnType<typeof waitForDesktopHostUpdated>;
  normalizeHostUrl: (raw: string) => string | null;
};

export type RecoveryScreenProps = {
  variant: RecoveryVariant;
  hostUrl?: string;
  hostLabel?: string;
  hostId?: string;
  onRetry?: () => void;
  onChooseRemote?: () => void;
  showRemoteForm?: boolean;
  onCloseRemoteForm?: () => void;
  onSwitchToLocalFromRemote?: () => void;
  onEnterLocalSetup?: () => void;
  isRetrying?: boolean;
  localAvailable?: boolean;
  isDesktopShell?: boolean;
  restartDesktopApp?: () => Promise<boolean>;
  desktopHosts?: RecoveryDesktopHosts;
  reloadConfig?: () => Promise<void>;
  reloadWindow?: () => void;
  testID?: string;
};

export function RecoveryScreen(props: RecoveryScreenProps) {
  const desktop = () => props.isDesktopShell === true;
  const restart = async () => (props.restartDesktopApp ? props.restartDesktopApp() : false);

  const persistFirstChoice = async (choice: "local" | "remote") => {
    const hosts = props.desktopHosts;
    if (!desktop() || !hosts) return;
    const config = await hosts.desktopHostsGet();
    const next = { ...config, initialHostChoiceCompleted: true };
    if (choice === "local") next.defaultHostId = "local";
    await hosts.desktopHostsSet(next);
  };

  const handleRecoveryRetry = async () => {
    if (desktop()) {
      await restart();
      return;
    }
    await props.reloadConfig?.();
    props.onRetry?.();
  };

  const handleRecoveryUseLocal = async () => {
    const step = resolveRecoveryNextStep(props.variant, "use-local");
    if (step.kind === "local-setup") {
      props.onEnterLocalSetup?.();
      return;
    }
    await persistFirstChoice("local");
    if (desktop()) {
      await restart();
      return;
    }
    props.reloadWindow?.();
  };

  const serverUpdate = signal<ServerUpdateState>({ kind: "idle" });
  const updatableHostId = signal<string | null>(null);

  effect(() => {
    updatableHostId.set(null);
    const hostId = props.hostId;
    const hosts = props.desktopHosts;
    if (props.variant !== "remote-incompatible" || !hostId || !desktop() || !hosts) return;
    let cancelled = false;
    void hosts.desktopHostsGet().then((config) => {
      const host = config.hosts.find((entry) => entry.id === hostId);
      const directUrl = hosts.normalizeHostUrl(host?.apiUrl || host?.url || "");
      if (!cancelled && directUrl) updatableHostId.set(hostId);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  });

  const handleUpdateServer = async (targetHostId: string) => {
    const hosts = props.desktopHosts;
    if (!hosts) return;
    serverUpdate.set({ kind: "updating" });
    try {
      const result = await hosts.desktopHostUpdateServer(targetHostId);
      if (result.status === "auth") {
        serverUpdate.set({ kind: "auth" });
        return;
      }
      if (result.status === "failed") {
        serverUpdate.set({ kind: "refused", error: result.error });
        return;
      }
      if (await hosts.waitForDesktopHostUpdated(targetHostId) === "timeout") {
        serverUpdate.set({ kind: "timeout" });
        return;
      }
      if (!await restart()) serverUpdate.set({ kind: "idle" });
    } catch {
      serverUpdate.set({ kind: "timeout" });
    }
  };

  const handleRecoveryUseRemote = () => {
    const step = resolveRecoveryNextStep(props.variant, "use-remote");
    if (step.kind === "remote-form") props.onChooseRemote?.();
  };

  const localAvailable = () => props.localAvailable !== false;

  const descriptionHost = () => {
    const label = props.hostLabel?.trim();
    if (label) return redactSensitiveUrl(label);
    return props.hostUrl ? redactSensitiveUrl(props.hostUrl) : undefined;
  };
  const redactedHostUrl = () => props.hostUrl ? redactSensitiveUrl(props.hostUrl) : undefined;

  const switchToLocal = () => {
    void persistFirstChoice("local").then(() => {
      if (desktop()) void restart();
      else props.onEnterLocalSetup?.();
    });
  };

  return props.showRemoteForm ? (
    <RemoteConnectionForm
      testID={props.testID}
      onBack={props.onCloseRemoteForm || (() => props.onChooseRemote?.())}
      initialUrl={props.variant === "remote-wrong-service" ? "" : (props.hostUrl || "")}
      initialLabel={props.variant === "remote-wrong-service" ? "" : (props.hostLabel || "")}
      isRecoveryMode
      showInstancePicker={!localAvailable()}
      onSwitchToLocal={localAvailable() ? (props.onSwitchToLocalFromRemote || switchToLocal) : undefined}
    />
  ) : (
    <DesktopConnectionRecovery
      testID={props.testID}
      variant={props.variant}
      hostLabel={props.hostLabel}
      hostUrl={props.hostUrl}
      descriptionHost={descriptionHost()}
      redactedHostUrl={redactedHostUrl()}
      onRetry={() => void handleRecoveryRetry()}
      onUseLocal={localAvailable() ? () => void handleRecoveryUseLocal() : undefined}
      onUseRemote={handleRecoveryUseRemote}
      isRetrying={props.isRetrying === true}
      onUpdateServer={updatableHostId() ? () => void handleUpdateServer(updatableHostId() ?? "") : undefined}
      serverUpdate={serverUpdate()}
    />
  );
}
