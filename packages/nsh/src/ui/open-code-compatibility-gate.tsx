import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { OpenCodeCompatibility, recoverOpenCode } from "@/lib/opencode/compatibility";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { subscribeRuntimeEndpointChanged } from "../state/runtime-switch";
import { Button } from "./button";
import { DesktopHostSwitcherInline } from "./desktop-host-switcher-inline";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";

type Action = Parameters<typeof recoverOpenCode>[0] & string;
type CompatibilityCheck = () => Promise<OpenCodeCompatibility | null>;

export type CompatibilityGateHost = {
  takeCompatibilityCheck: CompatibilityCheck;
  runCompatibilityCheck: CompatibilityCheck;
  recoverOpenCode: typeof recoverOpenCode;
  reload: () => void;
  dismissInitialLoading?: () => void;
};

export type CompatibilityGateProps = {
  enabled?: boolean;
  subscribeForRecheck?: (recheck: () => void) => () => void;
  host?: CompatibilityGateHost;
  showDesktopSwitcher?: boolean;
  children?: JSX.Element;
  testID?: string;
};

const DOWNLOAD_GUIDE = "https://opencode.ai/download";
const BUNDLED_GUIDE = "https://github.com/openchamber/openchamber/releases/latest";

function RecoveryScreen(props: {
  compatibility: OpenCodeCompatibility;
  operation: Action | null;
  failed: boolean;
  recover: (action: Action) => void;
  showDesktopSwitcher?: boolean;
  testID?: string;
}) {
  const external = () => props.compatibility.installation === "external";
  const bundled = () => props.compatibility.installation === "bundled";
  const outdated = () => Boolean(props.compatibility.minimumVersion && props.compatibility.version?.startsWith("2."));
  const title = () => t(outdated() ? "opencodeCompatibility.outdatedTitle" : "opencodeCompatibility.title");
  const guide = () => bundled() ? BUNDLED_GUIDE : DOWNLOAD_GUIDE;
  const description = () => {
    const key = bundled() ? "opencodeCompatibility.bundled"
      : outdated() ? external() ? "opencodeCompatibility.outdatedExternal" : "opencodeCompatibility.outdatedLocal"
      : external() ? "opencodeCompatibility.external" : "opencodeCompatibility.local";
    const detail = t(key, { version: props.compatibility.version ?? "", minimum: props.compatibility.minimumVersion ?? "" });
    return props.compatibility.canInstall ? `${detail} ${t("opencodeCompatibility.installDescription")}` : detail;
  };
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const installLabel = () => t(props.operation === "install-v2" ? "opencodeCompatibility.installing" : outdated() ? "opencodeCompatibility.update" : "opencodeCompatibility.install");
  const checkLabel = () => t(props.operation === "reconnect" ? "opencodeCompatibility.reconnecting" : "opencodeCompatibility.reconnect");

  return (
    <View role="region" accessibilityLabel={title()} testID={props.testID} class="h-full min-h-0 bg-background">
      <ScrollableOverlay outerClass="flex-1" contentClass="grow items-center justify-center px-6 py-10 text-foreground select-none" disableHorizontal>
        <View class="w-full max-w-sm flex-col items-center" desktop={{ windowDrag: true }}>
          <OpenChamberLogo width={48} height={48} />
          <Text role="header" accessibilityLevel={1} class="mt-6 text-center text-xl font-semibold tracking-tight">{title()}</Text>
          <Text testID={part("description")} class="mt-2 text-balance text-center text-sm leading-relaxed text-muted-foreground">{description()}</Text>
          {props.compatibility.version ? (
            <View testID={part("versions")} class="mt-5 flex-row items-center gap-2 rounded-md border border-border px-2.5 py-1 font-mono text-xs" style={{ direction: "ltr" }} accessibilityElementsHidden>
              <Text class="text-muted-foreground">{props.compatibility.version}</Text>
              <Icon name="arrow-right" class="size-3.5 text-muted-foreground" />
              <Text class="text-foreground">{outdated() ? `${props.compatibility.minimumVersion}+` : "2.x"}</Text>
            </View>
          ) : null}
          {props.compatibility.binary ? (
            <Text testID={part("binary")} class="mt-2 max-w-full break-all text-center font-mono text-xs text-muted-foreground select-text" style={{ direction: "ltr" }}>{props.compatibility.binary}</Text>
          ) : null}
          {props.failed ? (
            <Text role="alert" testID={part("error")} class="mt-5 rounded-md border border-status-error/30 bg-status-error-background px-3 py-2 text-center text-sm text-status-error-text">{t("opencodeCompatibility.failed")}</Text>
          ) : null}
          <View class="mt-7 flex-row flex-wrap items-center justify-center gap-2" desktop={{ windowDrag: false }}>
            {props.compatibility.canInstall ? (
              <Button testID={part("install")} accessibilityLabel={installLabel()} disabled={props.operation !== null} onPress={() => props.recover("install-v2")}>
                {props.operation === "install-v2" ? <Spinner /> : <Icon name="download" class="size-4" />}
                <Text accessibilityLiveRegion={props.operation === "install-v2" ? "polite" : undefined}>{installLabel()}</Text>
              </Button>
            ) : null}
            <Button testID={part("check")} accessibilityLabel={checkLabel()} variant={props.compatibility.canInstall ? "ghost" : "default"} disabled={props.operation !== null} onPress={() => props.recover("reconnect")}>
              {props.operation === "reconnect" ? <Spinner /> : <Icon name="refresh" class="size-4" />}
              <Text accessibilityLiveRegion={props.operation === "reconnect" ? "polite" : undefined}>{checkLabel()}</Text>
            </Button>
          </View>
          <View
            testID={part("guide")}
            role="link"
            accessibilityLabel={t("opencodeCompatibility.guide")}
            onPress={() => void openUrl(guide())}
            desktop={{ windowDrag: false }}
            class={`mt-6 flex-row items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground ${FOCUS_FILL}`}
          >
            <Text>{t("opencodeCompatibility.guide")}</Text>
            <Icon name="external-link" class="size-3" />
          </View>
          <View class="mt-3 w-full" desktop={{ windowDrag: false }}>
            {props.showDesktopSwitcher === false ? null : <DesktopHostSwitcherInline isDesktopShell={props.showDesktopSwitcher} testID={part("switch-machine")} />}
          </View>
        </View>
      </ScrollableOverlay>
    </View>
  );
}

export function OpenCodeCompatibilityGate(props: CompatibilityGateProps) {
  const compatibility = signal<OpenCodeCompatibility | null>(null);
  const operation = signal<Action | null>(null);
  const failed = signal(false);
  let generation = 0;
  let recoveryRevision: number | null = null;

  effect(() => {
    const host = props.host;
    if (props.enabled === false || !host) return;
    const check = async (request: CompatibilityCheck) => {
      const revision = ++generation;
      try {
        const result = await request();
        if (revision === generation && result && result.state !== "unavailable") compatibility.set(result);
      } catch {
        return;
      }
    };
    void check(host.takeCompatibilityCheck);
    const stopRechecking = props.subscribeForRecheck?.(() => {
      if (recoveryRevision === null) void check(host.runCompatibilityCheck);
    });
    const unsubscribe = subscribeRuntimeEndpointChanged(() => {
      generation += 1;
      recoveryRevision = null;
      compatibility.set(null);
      operation.set(null);
      failed.set(false);
      void check(host.runCompatibilityCheck);
    });
    cleanup(() => {
      generation += 1;
      recoveryRevision = null;
      operation.set(null);
      unsubscribe();
      stopRechecking?.();
    });
  });

  effect(() => {
    if (props.enabled !== false && compatibility()?.state === "incompatible") untracked(() => props.host?.dismissInitialLoading?.());
  });

  const recover = async (action: Action) => {
    const host = props.host;
    if (!host || props.enabled === false || recoveryRevision !== null) return;
    const revision = ++generation;
    recoveryRevision = revision;
    operation.set(action);
    failed.set(false);
    try {
      const result = await host.recoverOpenCode(action);
      if (revision !== generation) return;
      if (result.state === "incompatible") compatibility.set(result.compatibility);
      else host.reload();
    } catch {
      if (revision === generation) failed.set(true);
    } finally {
      if (recoveryRevision === revision) {
        recoveryRevision = null;
        operation.set(null);
      }
    }
  };

  const blocked = computed(() => props.enabled !== false && compatibility()?.state === "incompatible");
  return (
    <>
      {blocked() ? (() => {
        const result = compatibility();
        return result && <RecoveryScreen testID={props.testID} compatibility={result} operation={operation()} failed={failed()} recover={(action) => void recover(action)} showDesktopSwitcher={props.showDesktopSwitcher} />;
      })() : untracked(() => props.children)}
    </>
  );
}
