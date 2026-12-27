import { cleanup, Clipboard, computed, effect, signal, untracked } from "nsh";

import { trackerSettingsCopy } from "@/components/sections/integrations/trackerSettingsCopy";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { TrackerConnectResult, TrackerConnectTokenInput } from "@/lib/api/types";
import { reportSettingsSaveState } from "@/lib/persistence";

import { openUrl } from "../host/open-url";
import { t, translate } from "../lib/i18n";
import { toast } from "./toast";
import type { TrackerSettingsProps } from "./tracker-settings";
import {
  AUTHORIZATION_POLL_MS,
  AUTHORIZATION_WATCH_MS,
  authorizationCompleted,
  COPIED_MS,
  NO_AUTH,
  snapshotAccounts,
  typedOrigin,
} from "./tracker-settings-model";

export function createTrackerSettings(props: TrackerSettingsProps) {
  const trackers = props.trackers ?? getRegisteredRuntimeAPIs()?.trackers;
  const auth = () => props.trackerAuth ?? NO_AUTH;
  const providerId = () => props.descriptor.id;
  const provider = () => props.descriptor.name;
  const copy = () => trackerSettingsCopy(providerId());
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const isBusy = signal(false);
  const isWaiting = signal(false);
  const open = signal(false);
  const instance = signal("");
  const username = signal("");
  const token = signal("");
  const clientId = signal("");
  const clientSecret = signal("");
  const copied = signal(false);
  const method = signal<"oauth" | "token">(props.descriptor.authMethods.includes("oauth") ? "oauth" : "token");
  const adding = signal(false);
  const reconnectFor = signal<string | null>(null);
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt: string | null = null;

  const stopWaiting = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    isWaiting.set(false);
  };
  cleanup(() => {
    stopWaiting();
    if (copiedTimer !== null) clearTimeout(copiedTimer);
  });

  const cancelSignIn = () => {
    stopWaiting();
    adding.set(false);
    reconnectFor.set(null);
    const current = attempt;
    attempt = null;
    if (current && trackers) void trackers.authCancel(providerId(), current).catch(() => undefined);
  };

  const signsInThroughService = computed(() => Boolean(props.extension?.tracker.login));
  const needsRead = computed(() => signsInThroughService() || !auth().entry.hasChecked);
  const trackerId = computed(providerId);
  effect(() => {
    const id = trackerId();
    const options = signsInThroughService() ? { force: true } : undefined;
    if (trackers && needsRead()) void untracked(() => auth().refreshStatus(trackers, id, options));
  });

  const failureText = (result: Extract<TrackerConnectResult, { ok: false }>): string => {
    const name = provider();
    switch (result.code) {
      case "TOKEN_REQUIRED": return t("settings.integrations.tracker.toast.tokenRequired");
      case "TOKEN_REFUSED": return t("settings.integrations.tracker.toast.tokenRefused", { provider: name });
      case "USERNAME_REQUIRED": return t("settings.integrations.tracker.toast.usernameRequired");
      case "USERNAME_INVALID": return t("settings.integrations.tracker.toast.usernameInvalid", { provider: name });
      case "INSTANCE_REQUIRED": return t("settings.integrations.tracker.toast.instanceRequired");
      case "INSTANCE_INVALID": return t("settings.integrations.tracker.toast.instanceInvalid");
      case "INSTANCE_MISMATCH": return t("settings.integrations.tracker.toast.instanceMismatch");
      case "UNSUPPORTED_INSTANCE": return result.message || t("settings.integrations.tracker.toast.unsupportedInstance", { provider: name });
      case "CLIENT_MISSING": return t("settings.integrations.tracker.toast.clientRequired");
      case "TRACKER_UNAVAILABLE": return t("settings.integrations.tracker.toast.unavailable", { provider: name });
      case "CONNECT_SUPERSEDED": return t("settings.integrations.tracker.toast.superseded");
      case "ACCOUNT_MISMATCH": return t("settings.integrations.tracker.toast.accountMismatch", { provider: name });
      default: return result.message || t("settings.integrations.tracker.toast.connectFailed", { provider: name });
    }
  };

  const derived = () => {
    const { descriptor, extension } = props;
    const status = auth().entry.status;
    const connect = status?.connect;
    const takesToken = Boolean(extension) && descriptor.authMethods.includes("token");
    const takesOauth = descriptor.authMethods.includes("oauth");
    const bothMethods = takesOauth && takesToken;
    const formMethod: "oauth" | "token" = !takesToken ? "oauth" : !takesOauth ? "token" : method();
    const savedClientSite = connect?.clients?.[0] ?? null;
    const reconnectId = reconnectFor();
    const reconnectSite = reconnectId !== null ? (status?.accounts ?? []).find((entry) => entry.id === reconnectId)?.instance ?? null : null;
    const needsInstance = Boolean(extension) && connect?.instances.kind === "user" && reconnectId === null
      && (!connect.instance
        || (formMethod === "oauth" && !status?.connected && savedClientSite !== null)
        || (descriptor.capabilities.multipleAccounts && adding() && formMethod !== "oauth"));
    const instanceOrigin = reconnectSite ?? (needsInstance ? typedOrigin(instance()) : connect?.instance ?? null);
    const needsClient = formMethod === "oauth" && (reconnectSite
      ? savedClientSite !== reconnectSite
      : !connect?.hasClient || (needsInstance && instanceOrigin !== null && instanceOrigin !== savedClientSite));
    const tokenFormat = extension?.tracker.token;
    const needsUsername = takesToken && tokenFormat?.username === true;
    const createTokenUrl = tokenFormat?.createPath && instanceOrigin ? `${instanceOrigin}${tokenFormat.createPath}` : null;
    const instanceInput = needsInstance ? instance().trim() || undefined : undefined;
    return {
      status, connect, takesToken, takesOauth, bothMethods, formMethod, reconnectSite, needsInstance,
      needsClient, tokenFormat, needsUsername, createTokenUrl, instanceInput,
    };
  };

  const startConnect = async () => {
    if (!trackers) return;
    const d = derived();
    const name = provider();
    stopWaiting();
    isBusy.set(true);
    const previous = snapshotAccounts(auth().current());
    try {
      if (props.extension) {
        if (d.needsInstance && !instance().trim()) {
          toast.error(t("settings.integrations.tracker.toast.instanceRequired"));
          return;
        }
        const nextClientId = clientId().trim();
        if (nextClientId || d.needsClient) {
          if (!nextClientId) {
            toast.error(t("settings.integrations.tracker.toast.clientRequired"));
            return;
          }
          reportSettingsSaveState("saving");
          const saved = await trackers.authSaveOAuthClient(providerId(), {
            instance: d.instanceInput ?? d.reconnectSite ?? undefined,
            clientId: nextClientId,
            clientSecret: clientSecret().trim() || undefined,
          });
          if (!saved.ok) {
            reportSettingsSaveState("error");
            toast.error(failureText(saved));
            return;
          }
          reportSettingsSaveState("saved");
          clientSecret.set("");
        }
      }
      const payload = await trackers.authStart(providerId(), props.isDesktopShell ? "desktop" : "web", {
        instance: d.instanceInput,
        accountId: reconnectFor() ?? undefined,
      });
      attempt = payload.attempt ?? null;
      isWaiting.set(true);
      open.set(true);
      void openUrl(payload.authorizationUrl);
      const deadline = Date.now() + AUTHORIZATION_WATCH_MS;
      pollTimer = setInterval(() => {
        void (async () => {
          if (Date.now() > deadline) {
            stopWaiting();
            toast.error(translate(copy().toastAuthorizationFailed, { provider: name }));
            return;
          }
          const next = await auth().refreshStatus(trackers, providerId(), { force: true });
          if (authorizationCompleted(previous, snapshotAccounts(next))) {
            stopWaiting();
            attempt = null;
            clientId.set("");
            adding.set(false);
            reconnectFor.set(null);
            toast.success(translate(copy().toastConnected, { provider: name }));
            props.onFocusWindow?.();
          }
        })();
      }, AUTHORIZATION_POLL_MS);
    } catch (error) {
      toast.error(
        translate(copy().toastStartConnectFailed, { provider: name }),
        props.extension && error instanceof Error && error.message ? { description: error.message } : undefined,
      );
      stopWaiting();
    } finally {
      isBusy.set(false);
    }
  };

  const connectToken = async () => {
    if (!trackers) return;
    const d = derived();
    const nextToken = token().trim();
    if (!nextToken) {
      toast.error(t("settings.integrations.tracker.toast.tokenRequired"));
      return;
    }
    if (d.needsUsername && !username().trim()) {
      toast.error(t("settings.integrations.tracker.toast.usernameRequired"));
      return;
    }
    if (d.needsInstance && !instance().trim()) {
      toast.error(t("settings.integrations.tracker.toast.instanceRequired"));
      return;
    }
    isBusy.set(true);
    reportSettingsSaveState("saving");
    try {
      const input: TrackerConnectTokenInput = { token: nextToken };
      if (d.needsUsername) input.username = username().trim();
      if (d.needsInstance) input.instance = instance().trim();
      const target = reconnectFor();
      if (target) input.accountId = target;
      const result = await trackers.authConnectToken(providerId(), input);
      if (!result.ok) {
        reportSettingsSaveState("error");
        toast.error(failureText(result));
        return;
      }
      token.set("");
      username.set("");
      adding.set(false);
      reconnectFor.set(null);
      reportSettingsSaveState("saved");
      await auth().refreshStatus(trackers, providerId(), { force: true });
      toast.success(translate(copy().toastConnected, { provider: provider() }));
    } finally {
      isBusy.set(false);
    }
  };

  const activateAccount = async (accountId: string) => {
    if (!trackers || !accountId) return;
    isBusy.set(true);
    try {
      auth().setStatus(providerId(), await trackers.authActivate(providerId(), accountId));
      toast.success(translate(copy().toastAccountSwitched, { provider: provider() }));
    } catch {
      toast.error(translate(copy().toastAccountSwitchFailed, { provider: provider() }));
    } finally {
      isBusy.set(false);
    }
  };

  const disconnect = async () => {
    if (!trackers) return;
    isBusy.set(true);
    try {
      stopWaiting();
      await trackers.authDisconnect(providerId());
      reconnectFor.set(null);
      toast.success(translate(copy().toastDisconnected, { provider: provider() }));
      await auth().refreshStatus(trackers, providerId(), { force: true });
    } catch {
      toast.error(translate(copy().toastDisconnectFailed, { provider: provider() }));
    } finally {
      isBusy.set(false);
    }
  };

  const copyRedirect = async () => {
    const uri = derived().connect?.redirectUri ?? "";
    if (!uri) return;
    const written = await Clipboard.writeText(uri);
    if (written === "failed") return;
    copied.set(true);
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => copied.set(false), COPIED_MS);
  };

  return {
    derived, auth, provider, copy, providerId, isWaiting, adding, reconnectFor, part, method, instance, isBusy, clientId, clientSecret,
    copyRedirect, copied, username, token, startConnect, connectToken, cancelSignIn, disconnect, trackers, open, activateAccount,
  };
}

export type TrackerConnection = ReturnType<typeof createTrackerSettings>;
