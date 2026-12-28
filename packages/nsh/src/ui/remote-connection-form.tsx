import { cleanup, computed, effect, signal, Text, View } from "nsh";

import { parsePairingConnectionPayload } from "@/lib/connectionPayload";
import { confirmConnectLinkHeaders, invalidConnectLinkKey } from "@/lib/connectLinkHeadersConfirm";
import type { DesktopHost, HostProbeResult } from "@/lib/desktopHosts";

import { t, translate, type I18nKey } from "../lib/i18n";
import { Button as NativeButton } from "./button";
import type { ButtonProps } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { FOCUS_FILL } from "./focus";
import { Input } from "./input/input";

type Host = DesktopHost;
type HostSelection = { hosts: Host[]; defaultHostId: string; initialHostChoiceCompleted: true };
type ProbeResult = HostProbeResult;
type ProbeStatus = ProbeResult["status"];
type ResolvedUrl = { persistedUrl: string; redeemUrl: string | null };
type Feedback = { probe?: ProbeResult; error?: string; testing?: boolean };
type FormView = "instances" | "add" | "import";

export interface RemoteConnectionFormProps {
  onBack: () => void;
  showBackButton?: boolean;
  initialUrl?: string;
  initialLabel?: string;
  isRecoveryMode?: boolean;
  onConnect?: () => void;
  onSwitchToLocal?: () => void;
  showInstancePicker?: boolean;
  resolveDesktopHostUrl?: (url: string) => ResolvedUrl | null;
  desktopHostProbe?: (url: string) => Promise<ProbeResult>;
  desktopHostsGet?: () => Promise<{ hosts: Host[] }>;
  desktopHostsSet?: (config: HostSelection) => Promise<void>;
  importDesktopHostPairing?: (link: string, hosts: Host[]) => Promise<{ hosts: Host[]; hostId: string }>;
  isDesktopShell?: () => boolean;
  restartDesktopApp?: () => Promise<boolean | void>;
  navigateToRedeemUrl?: (url: string) => void;
  initialView?: FormView;
  initialConnectLink?: string;
  initialFeedback?: Feedback;
  testID?: string;
}

const MESSAGE = {
  "update-recommended": "onboarding.remoteConnection.probe.updateRecommendedMessage",
  incompatible: "onboarding.remoteConnection.probe.incompatibleMessage",
  "wrong-service": "onboarding.remoteConnection.probe.wrongServiceMessage",
  unreachable: "onboarding.remoteConnection.probe.unreachableMessage",
} satisfies Record<string, I18nKey>;

function isBlocking(status?: ProbeStatus): status is "incompatible" | "wrong-service" | "unreachable" {
  return status === "incompatible" || status === "wrong-service" || status === "unreachable";
}

const BODY = "text-[14px] leading-[20px]";
const SMALL = "text-[12px] leading-[16px]";
const PANEL = "w-full rounded-lg border p-3";
const BACK = "px-0 text-muted-foreground hover:text-foreground";

function Button(props: ButtonProps) {
  return <NativeButton {...props} class={`${FOCUS_FILL} ${props.class ?? ""}`} />;
}

function FormHeading(props: { title: string; description: string; testID?: string }) {
  return (
    <View class="gap-2">
      <Text testID={props.testID && `${props.testID}-title`} role="header" accessibilityLevel={1}
        class="text-center text-[20px] leading-[28px] font-semibold text-foreground">
        {props.title}
      </Text>
      <Text testID={props.testID && `${props.testID}-description`} class={`${BODY} text-center text-muted-foreground`}>{props.description}</Text>
    </View>
  );
}

export function RemoteConnectionForm(props: RemoteConnectionFormProps) {
  const url = signal(props.initialUrl ?? "");
  const label = signal(props.initialLabel ?? "");
  const connectLink = signal(props.initialConnectLink ?? "");
  const feedback = signal<Feedback>(props.initialFeedback ?? {});
  const hosts = signal<Host[]>([]);
  const view = signal<FormView>(props.initialView ?? (props.showInstancePicker ? "instances" : "add"));
  const confirming = signal(false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const headersConfirm = useConfirmDialog({ get cancel() { return t("dialog.common.actions.cancel"); } }, id("confirm"));
  const shownView = computed(() => props.showInstancePicker ? view() : "add");
  const resolvedUrl = computed(() => props.resolveDesktopHostUrl?.(url()) ?? null);
  const testing = computed(() => feedback().testing ?? false);
  const status = computed(() => feedback().probe?.status);
  let alive = true;
  let importing = false;
  cleanup(() => { alive = false; });

  const getHosts = async () => (await props.desktopHostsGet?.())?.hosts ?? [];
  const getHostsForChange = async () => {
    const get = props.desktopHostsGet;
    if (!get || !props.desktopHostsSet) throw new Error(t("onboarding.remoteConnection.errors.failedToSaveConnection"));
    return (await get()).hosts;
  };
  const save = async (updated: Host[], hostId: string) => {
    const persist = props.desktopHostsSet;
    if (!persist) throw new Error(t("onboarding.remoteConnection.errors.failedToSaveConnection"));
    await persist({ hosts: updated, defaultHostId: hostId, initialHostChoiceCompleted: true });
  };
  const probeHost = async (target: string): Promise<ProbeResult> =>
    await props.desktopHostProbe?.(target) ?? { status: "unreachable", latencyMs: 0 };

  effect(() => {
    if (!props.showInstancePicker) return;
    let current = true;
    void load();
    return () => { current = false; };

    async function load() {
      try {
        const next = await getHosts();
        if (current) hosts.set(next);
      } catch (err) {
        if (current) feedback.set({ ...feedback(), error: err instanceof Error ? err.message : String(err) });
      }
    }
  });

  const fail = (message: string) => {
    if (alive) feedback.set({ probe: feedback().probe, error: message });
  };

  const handleTest = async () => {
    const target = resolvedUrl();
    if (!target || testing()) return;
    feedback.set({ testing: true });
    try {
      const probe = await probeHost(target.persistedUrl);
      if (alive) feedback.set({ probe });
    } catch (err) {
      fail(err instanceof Error ? err.message : t("onboarding.remoteConnection.errors.connectionTestFailed"));
    }
  };

  const handleConnect = async () => {
    const target = resolvedUrl();
    if (!target || testing() || isBlocking(status())) return;
    const hostLabel = label().trim() || target.persistedUrl;
    const { onConnect, navigateToRedeemUrl, isDesktopShell, restartDesktopApp } = props;
    feedback.set({ testing: true });
    try {
      const probe = await probeHost(target.persistedUrl);
      if (!alive) return;
      const blocked = isBlocking(probe.status);
      feedback.set({ probe, testing: !blocked });
      if (blocked) return;

      const existing = await getHostsForChange();
      if (!alive) return;
      const match = existing.find((host) => host.url === target.persistedUrl);
      const host: Host = {
        id: match?.id ?? `host-${Date.now().toString(16)}`,
        label: hostLabel,
        url: target.persistedUrl,
        apiUrl: target.persistedUrl,
      };
      await save(match ? existing.map((previous) => previous.id === host.id ? host : previous) : [...existing, host], host.id);
      onConnect?.();
      if (target.redeemUrl) navigateToRedeemUrl?.(target.redeemUrl);
      else if (isDesktopShell?.()) await restartDesktopApp?.();
    } catch (err) {
      fail(err instanceof Error ? err.message : t("onboarding.remoteConnection.errors.failedToSaveConnection"));
    }
  };

  const selectHost = async (hostId: string) => {
    const restart = props.restartDesktopApp;
    try {
      const existing = await getHostsForChange();
      if (!alive) return;
      await save(existing, hostId);
      await restart?.();
    } catch (err) {
      fail(err instanceof Error ? err.message : t("onboarding.remoteConnection.errors.failedToSaveConnection"));
    }
  };

  const handleImport = async () => {
    const link = connectLink();
    if (importing || testing() || !link.trim()) return;
    feedback.set({ ...feedback(), error: undefined });
    const payload = parsePairingConnectionPayload(link);
    if (!payload) {
      feedback.set({ ...feedback(), error: translate(invalidConnectLinkKey(link)) });
      return;
    }
    importing = true;
    const restart = props.restartDesktopApp;
    try {
      if (!await confirmConnectLinkHeaders(payload, (request) => {
        confirming.set(true);
        return headersConfirm.confirm(request).finally(() => { if (alive) confirming.set(false); });
      }, translate) || !alive) return;
      feedback.set({ ...feedback(), testing: true });
      const existing = await getHostsForChange();
      if (!alive) return;
      const imported = await props.importDesktopHostPairing?.(link, existing);
      if (!alive) return;
      if (!imported) throw new Error();
      await save(imported.hosts, imported.hostId);
      await restart?.();
    } catch (err) {
      if (alive) feedback.set({
        probe: feedback().probe,
        error: err instanceof Error && err.message === "invalid-connect-link"
          ? t("settings.remoteInstances.direct.error.invalidConnectLink")
          : t("onboarding.remoteConnection.errors.failedToSaveConnection"),
      });
    } finally {
      importing = false;
    }
  };

  const plainError = () => {
    const error = feedback().error;
    return error ? <Text testID={id("error")} class={`${BODY} text-status-error`}>{error}</Text> : null;
  };

  const probePanel = () => {
    const probe = feedback().probe;
    if (!probe) return null;
    if (isBlocking(probe.status)) {
      return (
        <View testID={id("status")} class={`${PANEL} gap-3 border-status-error text-status-error`}>
          <View class="gap-1">
            <Text testID={id("status-title")} class={`${BODY} font-semibold`}>{t("onboarding.remoteConnection.status.connectionFailed")}</Text>
            <Text testID={id("status-message")} class={`${BODY} opacity-90`}>{t(MESSAGE[probe.status])}</Text>
          </View>
          <Text testID={id("status-suggestion")} class={`${SMALL} opacity-80`}>
            {t(probe.status === "unreachable"
              ? "onboarding.remoteConnection.status.suggestionsUnreachable"
              : "onboarding.remoteConnection.status.suggestionsWrongService")}
          </Text>
        </View>
      );
    }
    if (probe.status === "relay-limit") return null;
    const ok = probe.status === "ok";
    return (
      <View testID={id("status")} class={`${PANEL} ${ok ? "border-status-success text-status-success" : "border-status-warning text-status-warning"}`}>
        <Text class={BODY}>
          {ok ? t("onboarding.remoteConnection.status.connectedSuccessfully", { latencyMs: probe.latencyMs })
            : t(probe.status === "auth" ? "onboarding.remoteConnection.status.authWarning" : MESSAGE["update-recommended"])}
        </Text>
      </View>
    );
  };

  return (
    <View testID={props.testID} class="h-full items-center justify-center p-8 antialiased">
      <View class="w-full max-w-md gap-6" accessibilityElementsHidden={confirming()}>
        {() => {
          switch (shownView()) {
            case "instances":
              return <>
                <FormHeading testID={props.testID} title={t("desktopHostSwitcher.actions.switchInstance")} description={t("settings.remoteInstances.direct.description")} />
                {plainError()}
                <View class="gap-2">
                  {hosts().length === 0
                    ? <View testID={id("empty")} class="py-4"><Text class={`${BODY} text-center text-muted-foreground`}>{t("settings.remoteInstances.direct.state.empty")}</Text></View>
                    : hosts().map((host) => (
                      <Button testID={id(`host-${host.id}`)} variant="outline" class="w-full justify-start"
                        accessibilityLabel={host.label} onPress={() => void selectHost(host.id)}>
                        <Text class="min-w-0 truncate">{host.label}</Text>
                      </Button>
                    ))}
                </View>
                <View class="flex-row gap-2">
                  <Button testID={id("open-import")} variant="outline" class="min-w-0 flex-1" onPress={() => view.set("import")}
                    label={t("settings.remoteInstances.direct.import.action")} />
                  <Button testID={id("open-add")} class="min-w-0 flex-1" onPress={() => view.set("add")}
                    label={t("settings.remoteInstances.direct.actions.add")} />
                </View>
              </>;
            case "import":
              return <>
                <Button testID={id("back")} variant="ghost" class={`self-start ${BACK}`} onPress={() => view.set("instances")}
                  label={t("onboarding.common.actions.back")} />
                <FormHeading testID={props.testID} title={t("settings.remoteInstances.direct.import.action")} description={t("settings.remoteInstances.direct.import.description")} />
                <Input testID={id("link")} value={connectLink()} onChange={setConnectLink}
                  placeholder={t("settings.remoteInstances.direct.import.placeholder")} disabled={testing()} autoFocus />
                {plainError()}
                <Button testID={id("import")} class="self-start" onPress={() => void handleImport()}
                  disabled={testing() || !connectLink().trim()} label={t("settings.remoteInstances.direct.import.action")} />
              </>;
            case "add":
              return <>
                {(props.showBackButton ?? true) || props.showInstancePicker
                  ? <Button testID={id("back")} variant="ghost" class={`self-start ${BACK}`}
                    onPress={() => props.showInstancePicker ? view.set("instances") : props.onBack()}
                    label={t("onboarding.common.actions.back")} />
                  : null}
                <FormHeading testID={props.testID} title={t(props.isRecoveryMode ? "onboarding.remoteConnection.titleRecovery" : "onboarding.remoteConnection.title")}
                  description={t("onboarding.remoteConnection.description")} />
                <View class="gap-4">
                  <View>
                    <View class="h-6 pt-1">
                      <Text testID={id("url-caption")} class={`${BODY} h-[1.0625rem] self-start text-foreground`}>{t("onboarding.remoteConnection.field.serverAddress")}</Text>
                    </View>
                    <Input testID={id("url")} label={t("onboarding.remoteConnection.field.serverAddress")} value={url()} disabled={testing()}
                      placeholder={t("onboarding.remoteConnection.field.serverAddressPlaceholder")} onChange={changeUrl} />
                  </View>
                  <View>
                    <View class="h-6 pt-1">
                      <Text testID={id("label-caption")} class={`${BODY} h-[1.0625rem] self-start text-foreground`}>{t("onboarding.remoteConnection.field.nameOptional")}</Text>
                    </View>
                    <Input testID={id("label")} label={t("onboarding.remoteConnection.field.nameOptional")} value={label()} disabled={testing()}
                      placeholder={t("onboarding.remoteConnection.field.namePlaceholder")} onChange={(value) => label.set(value)} />
                  </View>
                </View>
                {probePanel()}
                {feedback().error ? <View testID={id("error")} class={`${PANEL} border-status-error text-status-error`}>
                  <Text class={BODY}>{feedback().error}</Text>
                </View> : null}
                <View class="flex-row gap-3">
                  <Button testID={id("test")} variant="outline" onPress={() => void handleTest()} disabled={!resolvedUrl() || testing()}
                    label={t(testing() ? "onboarding.remoteConnection.actions.testing" : "onboarding.remoteConnection.actions.testConnection")} />
                  <Button testID={id("connect")} onPress={() => void handleConnect()} disabled={!resolvedUrl() || testing() || isBlocking(status())}
                    label={t("onboarding.remoteConnection.actions.connectAndRestart")} />
                </View>
                {isBlocking(status()) ? <View class="gap-2 pt-2 border-t border-border">
                  <Text testID={id("alternatives")} class={`${SMALL} text-muted-foreground text-center`}>{t("onboarding.remoteConnection.actions.whatToDo")}</Text>
                  <View class="flex-row gap-2">
                    <Button testID={id("choose")} variant="outline" size="sm" class="min-w-0 flex-1" onPress={() => props.onBack()}
                      label={t("onboarding.remoteConnection.actions.chooseDifferentServer")} />
                    {!props.isRecoveryMode && props.onSwitchToLocal ? (
                      <Button testID={id("local")} variant="outline" size="sm" class="min-w-0 flex-1" onPress={() => props.onSwitchToLocal?.()}
                        label={t("onboarding.remoteConnection.actions.useLocalInstead")} />
                    ) : null}
                  </View>
                </View> : null}
              </>;
          }
        }}
      </View>
      {headersConfirm.dialog}
    </View>
  );

  function changeUrl(value: string) {
    url.set(value);
    feedback.set({});
  }

  function setConnectLink(value: string) {
    connectLink.set(value);
  }
}
