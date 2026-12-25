import { cleanup, effect, signal, Text, View } from "nsh";

import type { SignInMethod } from "@/components/sections/providers/providerAuth";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { SignInAction, SignInSuggestion } from "@/lib/account/signIns";
import type { SourceControlAPI, SourceControlIdentity } from "@/lib/api/types";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { trackerSettingsCopy } from "@/components/sections/integrations/trackerSettingsCopy";

import { t, template } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { ClaudeCodeSignIn } from "./claude-code-sign-in";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { GitHubComAccountSection } from "./git-hub-com-account-section";
import { ProviderInstanceAccounts } from "./provider-instance-accounts";
import { ProviderOAuthMethods } from "./provider-o-auth-methods";
import { SettingsControlGroup, SETTINGS_HELPER_CLASS } from "./settings-section";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type OpencodeAction = Extract<SignInAction, { type: "opencode" }>;
type SourceControlAction = Extract<SignInAction, { type: "source-control" }>;
type TrackerOutcome = "connected" | "expired" | "failed";
type OAuthOffer = { integrationId: string; methods: SignInMethod[] };
type Active = { login: SignInSuggestion; offer?: OAuthOffer };

export type SignInsHereTooProps = {
  logins?: readonly SignInSuggestion[];
  refresh?: () => void;
  providerDescriptor?: (provider: string) => SourceControlProviderDescriptor | undefined;
  providerRegistryStatus?: "idle" | "loading" | "ready" | "error";
  sourceControlIdentities?: readonly SourceControlIdentity[];
  sourceControl?: SourceControlAPI | null;
  refreshSourceControl?: (sourceControl: SourceControlAPI) => void;
  watchSourceControlAccountAdded?: (identity: SourceControlIdentity, onDone: () => void) => (() => void) | undefined;
  trackerName?: string;
  startTrackerSignIn?: (onEnd: (outcome: TrackerOutcome) => void) => (() => void) | undefined;
  focusDesktopWindow?: () => void;
  prepareOpenCodeSignIn?: (action: OpencodeAction) => Promise<OAuthOffer | undefined>;
  notifyCredentialChanged?: () => void;
  onOpenSettings?: (action: SignInAction) => void;
  testID?: string;
};

const providerNames = new Map([
  ["github", "GitHub"], ["gitlab", "GitLab"], ["gitea", "Gitea"], ["forgejo", "Forgejo"], ["linear", "Linear"],
  ["chatgpt", "ChatGPT"], ["openai", "OpenAI"], ["xai", "xAI"], ["opencode", "OpenCode"], ["claude-code", "Claude Code"],
]);

const hostOf = (instance: string) => instance.replace(/^https?:\/\//, "").replace(/\/+$/, "");
const loginKey = (login: SignInSuggestion) => `${login.provider}\u0000${login.account}`;
const part = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;
const copy = trackerSettingsCopy("linear");

function Unavailable(props: { onOpenSettings: () => void; testID?: string }) {
  return (
    <View class="flex-col gap-3 items-start">
      <Text testID={part(props.testID, "unavailable")} class={SETTINGS_HELPER_CLASS}>{t("settings.account.signIns.unavailable")}</Text>
      <Button testID={part(props.testID, "settings")} size="sm" variant="outline" onPress={props.onOpenSettings} label={t("settings.account.signIns.openSettings")} />
    </View>
  );
}

function SourceControlSignIn(props: {
  identity: SourceControlIdentity;
  descriptor: SourceControlProviderDescriptor;
  sourceControl: SourceControlAPI;
  watch?: SignInsHereTooProps["watchSourceControlAccountAdded"];
  onDone: () => void;
}) {
  effect(() => props.watch?.(props.identity, props.onDone));
  return () => props.descriptor.instances.legacyFlow?.instance === props.identity.instance
    ? <GitHubComAccountSection />
    : <ProviderInstanceAccounts descriptor={props.descriptor} identity={props.identity} sourceControl={props.sourceControl} />;
}

function SourceControlDialogBody(props: {
  action: SourceControlAction;
  sourceControl: SourceControlAPI | null;
  descriptor?: SourceControlProviderDescriptor;
  status: NonNullable<SignInsHereTooProps["providerRegistryStatus"]>;
  identities?: readonly SourceControlIdentity[];
  watch?: SignInsHereTooProps["watchSourceControlAccountAdded"];
  onDone: () => void;
  onOpenSettings: () => void;
  testID?: string;
}) {
  return () => {
    const { sourceControl, descriptor } = props;
    const unavailable = () => <Unavailable testID={props.testID} onOpenSettings={props.onOpenSettings} />;
    if (!sourceControl) return unavailable();
    if (!descriptor) {
      if (props.status === "idle" || props.status === "loading") {
        return <Text testID={part(props.testID, "loading")} class={SETTINGS_HELPER_CLASS}>{t("common.loading")}</Text>;
      }
      return unavailable();
    }
    const { provider } = props.action;
    const instance = props.action.instance ?? descriptor.instances.defaultInstance;
    if (!instance) return unavailable();
    const identity = props.identities?.find((known) => known.provider === provider && known.instance === instance) ?? { provider, instance };
    return <SourceControlSignIn identity={identity} descriptor={descriptor} sourceControl={sourceControl} watch={props.watch} onDone={props.onDone} />;
  };
}

function SignInRow(props: {
  login: SignInSuggestion;
  provider: string;
  defaultInstance?: string | null;
  busy: boolean;
  onSignIn: () => void;
  testID?: string;
}) {
  const host = () => {
    const { login, defaultInstance } = props;
    if (login.action.type !== "source-control" || !login.instance) return null;
    const instance = hostOf(login.instance);
    return defaultInstance && hostOf(defaultInstance) === instance ? null : instance;
  };
  const title = () => [props.provider, props.login.label, host()].filter(Boolean).join(" · ");
  const machines = () => {
    const login = props.login;
    return login.unnamedMachines === 0 && login.machines.length > 0
      ? t("settings.account.signIns.machines", { machines: login.machines.join(", ") })
      : t("settings.account.signIns.machineCount", { count: login.devices.length });
  };
  return (
    <View testID={props.testID} class="min-w-0 flex-row items-center justify-between gap-3">
      <View class="min-w-0 flex-1 flex-col">
        <Text class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground" tooltip={<TooltipContent><Text>{title()}</Text></TooltipContent>}>{title()}</Text>
        <Text class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" tooltip={<TooltipContent><Text>{machines()}</Text></TooltipContent>}>{machines()}</Text>
      </View>
      <Button testID={part(props.testID, "action")} size="sm" variant="outline" class="shrink-0" disabled={props.busy} onPress={props.onSignIn} label={t("settings.account.signIns.action")} />
    </View>
  );
}

export function SignInsHereToo(props: SignInsHereTooProps) {
  const active = signal<Active | null>(null);
  const preparing = signal<string | null>(null);
  let run = 0;
  let stopTracker: (() => void) | undefined;
  const stop = () => {
    run += 1;
    stopTracker?.();
    stopTracker = undefined;
  };
  cleanup(stop);

  const sourceControl = () => props.sourceControl === undefined ? getRegisteredRuntimeAPIs()?.sourceControl ?? null : props.sourceControl;
  const providerName = (login: SignInSuggestion) => props.providerDescriptor?.(login.provider)?.label ?? providerNames.get(login.provider) ?? login.provider;
  const close = () => {
    stop();
    active.set(null);
    preparing.set(null);
    props.refresh?.();
  };
  const begin = async (login: SignInSuggestion) => {
    stop();
    const current = run;
    const { action } = login;
    preparing.set(action.type === "opencode" ? loginKey(login) : null);
    if (action.type === "opencode") {
      const offer = await props.prepareOpenCodeSignIn?.(action).catch(() => undefined);
      if (current !== run) return;
      preparing.set(null);
      active.set({ login, offer });
      return;
    }
    if (action.type === "source-control") {
      const api = sourceControl();
      if (api) props.refreshSourceControl?.(api);
    }
    active.set({ login });
    if (action.type === "linear" && props.startTrackerSignIn) {
      const cancel = props.startTrackerSignIn((outcome) => {
        if (current !== run) return;
        const provider = props.trackerName ?? "Linear";
        if (outcome === "connected") {
          toast.success(t(copy.toastConnected, { provider }));
          props.focusDesktopWindow?.();
        } else {
          toast.error(t(outcome === "expired" ? copy.toastAuthorizationFailed : copy.toastStartConnectFailed, { provider }));
        }
        close();
      });
      if (current === run) stopTracker = cancel;
      else cancel?.();
    }
  };

  const body = ({ login, offer }: Active) => {
    const { action } = login;
    const openSettings = () => {
      close();
      props.onOpenSettings?.(action);
    };
    switch (action.type) {
      case "source-control":
        return <SourceControlDialogBody action={action} sourceControl={sourceControl()} descriptor={props.providerDescriptor?.(action.provider)} status={props.providerRegistryStatus ?? "idle"} identities={props.sourceControlIdentities} watch={props.watchSourceControlAccountAdded} onDone={close} onOpenSettings={openSettings} testID={props.testID} />;
      case "linear":
        return props.startTrackerSignIn ? (
          <View class="flex-col gap-3">
            <Text class={SETTINGS_HELPER_CLASS}>{t(copy.flowDescription, { provider: props.trackerName ?? "Linear" })}</Text>
            <View class="flex-row flex-wrap items-center gap-2">
              <View class="flex-row items-center">
                <Text testID={part(props.testID, "waiting")} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{template(copy.flowWaiting)}</Text>
                <BusyDots class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" />
              </View>
              <Button testID={part(props.testID, "cancel")} size="sm" variant="ghost" onPress={close} label={t("settings.common.actions.cancel")} />
            </View>
          </View>
        ) : <Unavailable testID={props.testID} onOpenSettings={openSettings} />;
      case "claude-cli":
        return <ClaudeCodeSignIn onSignedIn={close} />;
      case "opencode":
        return offer?.methods.length ? (
          <ProviderOAuthMethods integrationId={offer.integrationId} methods={offer.methods} autoStart showMethodLabels={offer.methods.length > 1} onConnected={() => {
            props.notifyCredentialChanged?.();
            close();
          }} />
        ) : <Unavailable testID={props.testID} onOpenSettings={openSettings} />;
    }
  };

  return () => {
    const logins = props.logins ?? [];
    const current = active();
    if (logins.length === 0 && !current) return null;
    return (
      <SettingsControlGroup title={t("settings.account.signIns.title")} description={t("settings.account.signIns.description")}>
        <View testID={props.testID} class="flex-col gap-2">
          {logins.map((login, index) => (
            <SignInRow
              testID={part(props.testID, `row-${index}`)}
              login={login}
              provider={providerName(login)}
              defaultInstance={props.providerDescriptor?.(login.provider)?.instances.defaultInstance}
              busy={preparing() === loginKey(login)}
              onSignIn={() => void begin(login)}
            />
          ))}
        </View>
        {current ? (
          <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
            <DialogContent role="dialog" closeOnEscape closeOnBackdropPress testID={part(props.testID, "dialog")} class="max-w-lg">
              <DialogHeader>
                <DialogTitle>{t("settings.account.signIns.dialogTitle", { provider: providerName(current.login) })}</DialogTitle>
              </DialogHeader>
              <View class="min-w-0">{body(current)}</View>
            </DialogContent>
          </Dialog>
        ) : null}
      </SettingsControlGroup>
    );
  };
}
