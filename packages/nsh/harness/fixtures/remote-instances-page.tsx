import { host, signal, Storage, View } from "nsh";

import type { DesktopHost } from "@/lib/desktopHosts";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale, t } from "../../src/lib/i18n";
import { RemoteInstancesPage } from "../../src/ui/remote-instances-page";
import type { RemoteHostActions, SshEditorData } from "../../src/ui/remote-instances-page";
import { remoteInstancesStateOf, sshFixture } from "../../src/ui/remote-instances-page.states";

const noop = () => undefined;

export function RemoteInstancesPageFixture() {
  const state = remoteInstancesStateOf(String(host.params.state ?? ""));
  const saved = signal(state.host ? [state.host] : []);
  const isDesktop = state.desktop;
  const policy = { known: true, remoteMachines: state.allow };
  useUIStore.getState().setSettingsRemoteInstancesSelectedId(state.ssh ? sshFixture.id : null);
  if (state.locale) void showLocale(state.locale);
  const baseHost = state.host;
  const address = (entry: DesktopHost) => entry.relay ? t("mobile.connect.relay.badge") : entry.apiUrl ?? entry.url;
  const hosts: RemoteHostActions = {
    windows: (edit) => ({
      hosts: saved(), loading: false, refresh: noop,
      connectAccountMachine: async () => "connected",
      controlsFor: (entry: DesktopHost) => ({
        label: entry.label, address: address(entry), isDefault: false, isCurrent: false,
        status: entry.relay ? { reach: "unreachable", text: t("desktopHostSwitcher.status.unreachable") }
          : state.directError === "wrong-service" ? { reach: "refused", text: t("desktopHostSwitcher.status.wrongService") }
            : state.directError === "incompatible" ? { reach: "needs_update", text: t("desktopHostSwitcher.status.incompatible") }
              : { reach: "online", text: t("desktopHostSwitcher.status.connected") },
        switchTo: noop, openWindow: noop, setDefault: noop, edit: () => edit(entry, Boolean(entry.relay)), remove: async () => undefined,
      }),
    }),
    rename: async (entry) => {
      saved.update((list) => list.map((host) => host.id === entry.id ? entry : host));
      await Storage.setItem("rename", JSON.stringify({ label: entry.label, sameUrl: entry.url === baseHost?.url, sameApi: entry.apiUrl === baseHost?.apiUrl, sameRelay: entry.relay === baseHost?.relay, sameToken: entry.clientToken === baseHost?.clientToken, sameHeaders: entry.requestHeaders === baseHost?.requestHeaders }));
    },
    saveAddress: async () => undefined,
    importLink: async () => { throw new Error("The computer did not answer."); },
  };
  const editor = (): SshEditorData | null => {
    if (!state.ssh) return null;
    const ready = state.ssh === "ready";
    const failed = state.ssh === "error";
    return {
      title: sshFixture.nickname ?? sshFixture.id,
      state: t(ready ? "settings.remoteInstances.page.state.ready" : failed ? "settings.remoteInstances.page.state.problem" : "settings.remoteInstances.page.state.notConnected"),
      tone: ready ? "success" : failed ? "error" : "idle",
      localUrl: ready ? "http://127.0.0.1:32101" : undefined,
      canDisconnect: ready, primaryLabel: t(ready ? "settings.remoteInstances.sidebar.actions.disconnect" : "settings.remoteInstances.sidebar.actions.connect"),
      primaryDisabled: false, onPrimary: noop, retryLabel: t("settings.remoteInstances.sidebar.actions.retry"), retryDisabled: ready, onRetry: noop,
      error: failed ? { detail: "Connection ended." } : undefined,
      onRemove: noop,
      summary: { id: "instance", title: t("settings.remoteInstances.page.section.instance"), info: t("settings.remoteInstances.page.section.instanceDescription"), fields: [
        { id: "command", kind: "text", label: t("settings.remoteInstances.page.field.sshCommand"), value: sshFixture.sshCommand, set: noop },
        { id: "nickname", kind: "text", label: t("settings.remoteInstances.page.field.nickname"), value: sshFixture.nickname ?? "", set: noop },
        { id: "mode", kind: "select", label: t("settings.remoteInstances.page.field.mode"), hint: t("settings.remoteInstances.page.field.modeHint"), value: "managed", choices: [{ value: "managed", title: t("settings.remoteInstances.page.field.modeManaged") }, { value: "external", title: t("settings.remoteInstances.page.field.modeExternal") }], set: noop },
      ] },
      advanced: [], saving: false, dirty: false, onSave: noop,
      logs: { open: false, loading: false, lines: [], onOpen: noop, copy: noop, clear: noop },
    };
  };
  return <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: 650, direction: state.direction }}>
    <RemoteInstancesPage
      testID={state.id}
      isDesktopShell={isDesktop}
      remoteMachines={state.allow}
      hosts={hosts}
      machines={{ policy, accountsAvailable: false, machineList: { machines: [], hubOff: false, failureText: null, applyChange: noop }, testID: `${state.id}-machines` }}
      thisComputer={{ policy }}
      ssh={{ importsLoading: false, candidates: [], search: () => [], useCandidate: noop, create: async () => undefined, editorOf: editor }}
    />
  </View>;
}
