import { effect, signal, Text, untracked, View } from "nsh";

import type { useGitOperationRecovery } from "@/components/views/git/useGitOperationRecovery";
import { identityTransport, isCompleteIdentity } from "@/lib/api/git-identity";
import type { GitAuxiliaryBindingIntent, GitCheckoutHydrationRequirement, GitIdentityProfile, GitNetworkOperation } from "@/lib/api/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { IdentityApplicability } from "@/lib/source-control/applyIdentity";
import {
  gitRemoteHost,
  identityAccountConnected,
  instanceHost,
  instanceSshHostsFrom,
  remoteTraits,
  repositoryRemoteTraits,
  selectableIdentities,
  type RemoteTraits,
} from "@/lib/source-control/identity";
import type { useRepositoryBinding } from "@/lib/source-control/repository-binding";
import { effectiveRepositoryBinding } from "@/lib/source-control/types";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { IdentityDropdown } from "./git-header";
import { GitOperationStatus } from "./git-operation-status";
import { Icon } from "./icon";
import { Select } from "./select";
import {
  SETTINGS_FIELDS_STACK_CLASS,
  SETTINGS_HELPER_CLASS,
  SettingsControlGroup,
  SettingsGroupTitle,
  SettingsStackedField,
} from "./settings-section";

type RepositoryBinding = ReturnType<typeof useRepositoryBinding>;
type GitOperationRecovery = ReturnType<typeof useGitOperationRecovery>;
type RecoveryAction = NonNullable<ReturnType<GitOperationRecovery["start"]>>;
type SourceControlIdentities = Parameters<typeof instanceSshHostsFrom>[0];
type ConnectedAccountIds = Parameters<typeof identityAccountConnected>[1];
type AuxiliaryGrantAuthority = Omit<GitAuxiliaryBindingIntent & { operation: "remove" }, "operation">;

export type RepositoryBindingIdentitySupport = {
  binding?: Pick<RepositoryBinding, "status" | "read" | "isCurrent">;
  gitIdentityProfiles?: GitIdentityProfile[];
  globalGitIdentity?: GitIdentityProfile | null;
  connectedAccountIds?: ConnectedAccountIds;
  sourceControlIdentities?: SourceControlIdentities;
  refreshIdentityAccounts?: () => void;
  identityApplicability?: (identity: GitIdentityProfile, remote: RemoteTraits, instanceSshHosts: Readonly<Record<string, string>>) => IdentityApplicability;
};

export type AdditionalRemoteGrantsProps = RepositoryBindingIdentitySupport & {
  className?: string;
  directory: string;
  canConfigureTransportBinding?: boolean;
  grantIdentityToRemote?: (input: { directory: string; identity: GitIdentityProfile; remoteName: string }) => Promise<{ status: string }>;
  testID?: string;
};

export type AuxiliaryBindingSettingsProps = RepositoryBindingIdentitySupport & {
  className?: string;
  directory: string;
  recovery?: GitOperationRecovery;
  repositoryAuthor?: { userName?: string | null; userEmail?: string | null } | null;
  loadIdentities?: () => void;
  auxiliaryGrantIntent?: (identity: GitIdentityProfile, authority: AuxiliaryGrantAuthority) => GitAuxiliaryBindingIntent | null;
  configureAuxiliaryBinding?: (intent: GitAuxiliaryBindingIntent) => Promise<void>;
  runCheckoutHydration?: (parentRemoteName: string, onOperation: RecoveryAction["onOperation"]) => Promise<"done" | "failed">;
  testID?: string;
};

const EDITOR_CONTROL_CLASS = "max-w-none";
const EDITOR_ACTIONS_CLASS = "flex-row flex-wrap items-center gap-2";
const ALWAYS_APPLICABLE: IdentityApplicability = { applicable: true };

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function EditorStatus(props: { error?: boolean; children: string; testID?: string }) {
  return (
    <Text testID={props.testID} accessibilityLiveRegion={props.error ? "assertive" : undefined} class={cx(SETTINGS_HELPER_CLASS, props.error && "text-status-error")}>
      {props.children}
    </Text>
  );
}

const hydrationRequirements = (operation: GitNetworkOperation | undefined): GitCheckoutHydrationRequirement[] => {
  if (!operation || operation.target.operation !== "checkout-hydration") return [];
  const entries = [...operation.target.requirements];
  const discovered = [
    ...(operation.hydration?.submodules ?? []).map((item) => ({ kind: "submodule" as const, item })),
    ...(operation.hydration?.lfs ?? []).map((item) => ({ kind: "lfs" as const, item })),
  ];
  for (const { kind, item } of discovered) {
    const endpoint = item.endpoint;
    if (!endpoint) continue;
    if (!entries.some((entry) => entry.kind === kind && entry.path === item.path && entry.endpoint.fingerprint === endpoint.fingerprint)) {
      entries.push({ kind, path: item.path, endpoint });
    }
  }
  return entries;
};

const availableIdentitiesOf = (props: RepositoryBindingIdentitySupport) =>
  selectableIdentities(props.gitIdentityProfiles ?? [], props.globalGitIdentity ?? null, (profile) =>
    isCompleteIdentity(profile) && identityAccountConnected(profile, props.connectedAccountIds ?? (() => null)));

export function AdditionalRemoteGrants(props: AdditionalRemoteGrantsProps) {
  const pending = signal("");
  const error = signal(false);
  let request = 0;

  effect(() => {
    void props.binding;
    request += 1;
    untracked(() => {
      pending.set("");
      error.set(false);
    });
  });

  const grant = async (remoteName: string, identity: GitIdentityProfile) => {
    if (pending()) return;
    const current = request;
    const runtimeKey = getRuntimeKey();
    const isCurrent = () => request === current && runtimeKey === getRuntimeKey();
    pending.set(remoteName);
    error.set(false);
    const outcome = (await props.grantIdentityToRemote?.({ directory: props.directory, identity, remoteName })) ?? { status: "failed" };
    if (!isCurrent()) return;
    if (outcome.status !== "applied") error.set(true);
    pending.set("");
  };

  return () => {
    const read = props.binding?.read ?? null;
    const instanceSshHosts = instanceSshHostsFrom(props.sourceControlIdentities ?? []);
    const identities = availableIdentitiesOf(props);
    const effective = read ? effectiveRepositoryBinding(read) : null;
    const primaryRemote = effective?.providers[0]?.primaryRemote ?? effective?.remotes[0]?.name ?? "origin";
    const ungranted = (read?.repository.remotes ?? []).filter(
      (remote) => remote.name !== primaryRemote && effective?.remotes.find((entry) => entry.name === remote.name)?.readiness !== "ready",
    );
    if (!ungranted.length || !props.canConfigureTransportBinding) return null;
    return (
      <SettingsControlGroup
        testID={props.testID}
        title={t("gitView.remotes.title")}
        description={t("gitView.remotes.description")}
        class={cx("min-w-0", props.className)}
        contentClass={SETTINGS_FIELDS_STACK_CLASS}
      >
        {ungranted.map((remote) => {
          const traits = repositoryRemoteTraits(remote);
          return (
            <View testID={part(props.testID, `remote-${remote.name}`)} class="min-w-0 flex-row items-center gap-3">
              <View class="min-w-0 flex-1">
                <Text class="truncate text-[13.5px] leading-[20px] text-foreground">{remote.name}</Text>
                <Text class={cx(SETTINGS_HELPER_CLASS, "truncate")} tooltip={<Text>{remote.fetch.displayUrl}</Text>}>
                  {remote.fetch.displayUrl}
                </Text>
              </View>
              <IdentityDropdown
                activeProfile={null}
                identities={identities}
                onSelect={(profile: GitIdentityProfile) => void grant(remote.name, profile)}
                isApplying={pending() === remote.name}
                applicability={(profile: GitIdentityProfile) => props.identityApplicability?.(profile, traits, instanceSshHosts) ?? ALWAYS_APPLICABLE}
                triggerClass="shrink-0 border border-border"
                onOpen={() => props.refreshIdentityAccounts?.()}
              />
            </View>
          );
        })}
        {error() ? (
          <EditorStatus testID={part(props.testID, "error")} error>
            {t("settings.sourceControl.instance.status.operationFailed")}
          </EditorStatus>
        ) : null}
      </SettingsControlGroup>
    );
  };
}

export function AuxiliaryBindingSettings(props: AuxiliaryBindingSettingsProps) {
  const parentRemote = signal("");
  const selectedRequirement = signal("");
  const identityChoice = signal<{ endpoint: string; id: string } | null>(null);
  const saving = signal(false);
  const error = signal(false);
  const open = signal(false);
  let request = 0;
  const id = props.testID;

  effect(() => {
    void props.binding;
    request += 1;
    untracked(() => {
      parentRemote.set("");
      selectedRequirement.set("");
      identityChoice.set(null);
      saving.set(false);
      error.set(false);
      open.set(false);
    });
  });

  effect(() => {
    if (!open()) return;
    untracked(() => props.loadIdentities?.());
  });

  const kindLabel = (kind: GitCheckoutHydrationRequirement["kind"]) =>
    translate(kind === "submodule" ? "gitView.hydration.kind.submodule" : "gitView.hydration.kind.lfs");

  return () => {
    const binding = props.binding;
    const recovery = props.recovery;
    const read = binding?.read ?? null;
    const latest = recovery?.entry?.reads.at(-1)?.operation;
    const remoteName = parentRemote();
    const requirements =
      latest?.target.operation === "checkout-hydration" && latest.target.remote.name === remoteName ? hydrationRequirements(latest) : [];
    const keyOf = (entry: GitCheckoutHydrationRequirement) => JSON.stringify([entry.kind, entry.path, entry.endpoint.fingerprint]);
    const selected = requirements.find((entry) => keyOf(entry) === selectedRequirement());
    const remote = read?.repository.remotes.find((entry) => entry.name === remoteName);
    const remoteBase = remote?.fetch?.displayUrl;
    const carriedLfsAddress =
      selected?.kind === "lfs" && selected.path === "." && remoteBase && !remoteBase.endsWith(".git") && selected.endpoint.displayUrl === `${remoteBase}.git/info/lfs`
        ? `${remoteBase}/info/lfs`
        : undefined;
    const currentGrant =
      selected &&
      (read?.binding?.auxiliary.find((entry) => entry.kind === selected.kind && entry.endpoint.fingerprint === selected.endpoint.fingerprint) ??
        (carriedLfsAddress ? read?.binding?.auxiliary.find((entry) => entry.kind === "lfs" && entry.endpoint.displayUrl === carriedLfsAddress) : undefined));
    const instanceSshHosts = instanceSshHostsFrom(props.sourceControlIdentities ?? []);
    const availableIdentities = availableIdentitiesOf(props);
    const endpoint: RemoteTraits | null = selected ? remoteTraits(selected.endpoint.displayUrl) : null;
    const applicabilityOf = (identity: GitIdentityProfile): IdentityApplicability =>
      endpoint ? props.identityApplicability?.(identity, endpoint, instanceSshHosts) ?? ALWAYS_APPLICABLE : ALWAYS_APPLICABLE;
    const applicable = availableIdentities.filter((identity) => applicabilityOf(identity).applicable);
    const author = props.repositoryAuthor;
    const signedAs =
      author?.userName && author.userEmail
        ? applicable.find((identity) => identity.userName === author.userName && identity.userEmail === author.userEmail)
        : undefined;
    const proposedIdentity =
      signedAs ??
      applicable.find(
        (identity) =>
          identity.account &&
          endpoint?.host &&
          (instanceHost(identity.account.instance) === endpoint.host || gitRemoteHost(instanceSshHosts[identity.account.instance] ?? "") === endpoint.host),
      ) ??
      null;
    const choice = identityChoice();
    const identity =
      (choice?.endpoint === selected?.endpoint.fingerprint ? availableIdentities.find((entry) => entry.id === choice?.id) : null) ?? proposedIdentity;
    const transport = identity ? identityTransport(identity) : null;
    const busy = saving();
    const canConfigure = Boolean(props.configureAuxiliaryBinding);
    const canSave = Boolean(
      binding?.status === "ready" && read?.binding && remote && selected && canConfigure && !busy && identity && applicabilityOf(identity).applicable &&
        (transport !== "account" || identity?.account) && (transport !== "ssh" || identity?.sshCredentialId),
    );
    const canRemove = Boolean(binding?.status === "ready" && currentGrant && remote && canConfigure && !busy);
    const blocked = recovery?.blocked ?? false;

    const retryHydration = async () => {
      if (!remoteName || blocked || !recovery) return;
      const action = recovery.start();
      if (!action) return;
      error.set(false);
      try {
        const outcome = (await props.runCheckoutHydration?.(remoteName, action.onOperation)) ?? "done";
        if (outcome === "failed") error.set(true);
      } finally {
        action.finish();
      }
    };

    const save = async (operation: "configure" | "remove") => {
      if ((operation === "configure" && !canSave) || (operation === "remove" && !canRemove) || !binding?.isCurrent() || !read?.binding || !remote || !selected) return;
      const current = request;
      const runtimeKey = getRuntimeKey();
      const isCurrent = () => request === current && runtimeKey === getRuntimeKey();
      const authority: AuxiliaryGrantAuthority = {
        directory: props.directory,
        expectedRepositoryId: read.repository.repositoryId,
        expectedRevision: read.revision,
        expectedConfigRevision: read.repository.configRevision,
        parentRemote: remoteName,
        expectedParentFingerprint: remote.fetch.fingerprint,
        kind: selected.kind,
        path: selected.path,
        expectedEndpointFingerprint: selected.endpoint.fingerprint,
      };
      const intent: GitAuxiliaryBindingIntent | null =
        operation === "remove" ? { ...authority, operation } : identity ? props.auxiliaryGrantIntent?.(identity, authority) ?? null : null;
      if (!intent) return;
      saving.set(true);
      error.set(false);
      try {
        await props.configureAuxiliaryBinding?.(intent);
      } catch {
        if (isCurrent()) error.set(true);
      } finally {
        if (isCurrent()) saving.set(false);
      }
    };

    const authorizationNeeded = Boolean(requirements.length && latest && "error" in latest && latest.error.code === "AUTHENTICATION_REQUIRED");
    const readyRemotes = read?.binding?.remotes.filter((entry) => entry.readiness === "ready") ?? [];

    return (
      <Collapsible testID={id} open={open()} onOpenChange={(next) => open.set(next)} class={cx("min-w-0", props.className)}>
        <CollapsibleTrigger testID={part(id, "trigger")} class="w-auto justify-start gap-1.5 self-start">
          <SettingsGroupTitle>{t("gitView.hydration.title")}</SettingsGroupTitle>
          <Icon name={open() ? "arrow-up-s" : "arrow-down-s"} class="h-4 w-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SettingsControlGroup description={t("gitView.hydration.description")} class="min-w-0 pt-2" contentClass={SETTINGS_FIELDS_STACK_CLASS}>
            <SettingsStackedField label={t("gitView.hydration.parentRemote")} controlClass={EDITOR_CONTROL_CLASS}>
              <Select
                testID={part(id, "parent-remote")}
                label={t("gitView.hydration.parentRemote")}
                value={remoteName || null}
                placeholder={t("settings.sourceControl.transport.remoteLabel")}
                disabled={!read?.binding || busy || blocked}
                options={readyRemotes.map((entry) => ({ value: entry.name, title: entry.name }))}
                triggerClass="w-fit max-w-[13.5rem]"
                onValueChange={(value) => {
                  parentRemote.set(value);
                  selectedRequirement.set("");
                  identityChoice.set(null);
                }}
              />
            </SettingsStackedField>
            <GitOperationStatus entry={recovery?.entry} onRefresh={() => void recovery?.refresh()} onCancel={() => void recovery?.cancel()} />
            {authorizationNeeded ? <Text class={SETTINGS_HELPER_CLASS}>{t("gitView.hydration.authorizationNeeded")}</Text> : null}
            {requirements.length ? (
              <SettingsStackedField label={t("gitView.hydration.endpoint")} controlClass={EDITOR_CONTROL_CLASS}>
                <Select
                  testID={part(id, "endpoint")}
                  label={t("gitView.hydration.endpoint")}
                  value={selectedRequirement() || null}
                  placeholder={t("gitView.hydration.chooseEndpoint")}
                  disabled={busy}
                  options={requirements.map((entry) => ({ value: keyOf(entry), title: `${entry.path} · ${kindLabel(entry.kind)} · ${entry.endpoint.displayUrl}` }))}
                  triggerClass="w-fit max-w-[13.5rem]"
                  onValueChange={(value) => selectedRequirement.set(value)}
                />
              </SettingsStackedField>
            ) : null}
            {selected ? (
              <SettingsStackedField label={t("gitView.hydration.identity")} controlClass={EDITOR_CONTROL_CLASS}>
                <IdentityDropdown
                  activeProfile={identity}
                  identities={availableIdentities}
                  onSelect={(profile: GitIdentityProfile) => identityChoice.set({ endpoint: selected.endpoint.fingerprint, id: profile.id })}
                  isApplying={busy}
                  applicability={applicabilityOf}
                  triggerClass="w-full max-w-none border border-border"
                  menuAlign="start"
                  onOpen={() => props.refreshIdentityAccounts?.()}
                />
              </SettingsStackedField>
            ) : null}
            {latest?.hydration?.status === "client-missing" ? (
              <Text accessibilityLiveRegion="assertive" class={cx(SETTINGS_HELPER_CLASS, "text-status-warning")}>
                {t("gitView.hydration.lfsMissing")}
              </Text>
            ) : null}
            {error() ? (
              <EditorStatus testID={part(id, "error")} error>
                {t("settings.sourceControl.instance.status.operationFailed")}
              </EditorStatus>
            ) : null}
            <View class={EDITOR_ACTIONS_CLASS}>
              <Button
                testID={part(id, "retry")}
                size="sm"
                variant="outline"
                disabled={!remoteName || blocked || busy}
                onPress={() => void retryHydration()}
                label={t("gitView.hydration.retry")}
              />
              {selected ? (
                <>
                  <Button testID={part(id, "save")} size="sm" disabled={!canSave} onPress={() => void save("configure")} label={t("settings.common.actions.saveChanges")} />
                  {currentGrant ? (
                    <Button
                      testID={part(id, "remove")}
                      size="sm"
                      variant="ghost"
                      disabled={!canRemove}
                      onPress={() => void save("remove")}
                      label={t("settings.common.actions.delete")}
                    />
                  ) : null}
                </>
              ) : null}
            </View>
          </SettingsControlGroup>
        </CollapsibleContent>
      </Collapsible>
    );
  };
}
