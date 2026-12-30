import React from 'react';
import {
  gitRemoteHost,
  identityAccountConnected,
  instanceHost,
  instanceSshHostsFrom,
  remoteTraits,
  repositoryRemoteTraits,
  selectableIdentities,
  type RemoteTraits,
} from '@/lib/source-control/identity';
import { Button, ButtonFeedback } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type {
  GitAuxiliaryBindingIntent,
  GitCheckoutHydrationRequirement,
  GitIdentityProfile,
  GitNetworkOperation,
} from '@/lib/api/types';
import { identityTransport, isCompleteIdentity } from '@/lib/api/git-identity';
import {
  auxiliaryGrantIntent,
  grantIdentityToRemote,
  identityApplicability,
  type IdentityApplicability,
} from '@/lib/source-control/applyIdentity';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { GitOperationResultError, runCheckoutHydration } from '@/lib/boundGitNetworkOperation';
import { repositoryBindingOwner, useRepositoryBinding } from '@/lib/source-control/repository-binding';
import { effectiveRepositoryBinding } from '@/lib/source-control/types';
import { useConnectedAccountIds, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { useGitIdentitiesStore } from '@/stores/useGitIdentitiesStore';
import { useGitIdentity } from '@/stores/useGitStore';
import {
  SETTINGS_FIELDS_STACK_CLASS,
  SETTINGS_HELPER_CLASS,
  SettingsControlGroup,
  SettingsGroupTitle,
  SettingsStackedField,
} from '../shared/SettingsSection';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Icon } from '@/components/icon/Icon';
import { IdentityDropdown } from '@/components/views/git/GitHeader';
import { useGitOperationRecovery } from '@/components/views/git/useGitOperationRecovery';
import { GitOperationStatus } from '@/components/views/git/GitOperationStatus';

type SourceControlBindingSettingsProps = {
  className?: string;
  directory: string;
};

const EDITOR_CONTROL_CLASS = 'max-w-none';
const EDITOR_ACTIONS_CLASS = 'flex flex-wrap items-center gap-2';

const EditorError = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className={cn(SETTINGS_HELPER_CLASS, 'text-[var(--status-error)]')}>
    {children}
  </p>
);

const hydrationRequirements = (operation: GitNetworkOperation | undefined): GitCheckoutHydrationRequirement[] => {
  if (!operation || operation.target.operation !== 'checkout-hydration') return [];
  const entries = [...operation.target.requirements];
  const discovered = [
    ...(operation.hydration?.submodules ?? []).map((item) => ({ kind: 'submodule' as const, item })),
    ...(operation.hydration?.lfs ?? []).map((item) => ({ kind: 'lfs' as const, item })),
  ];
  for (const { kind, item } of discovered) {
    const endpoint = item.endpoint;
    if (!endpoint) continue;
    if (!entries.some((entry) => entry.kind === kind && entry.path === item.path
      && entry.endpoint.fingerprint === endpoint.fingerprint)) {
      entries.push({ kind, path: item.path, endpoint });
    }
  }
  return entries;
};

export const AdditionalRemoteGrants: React.FC<SourceControlBindingSettingsProps> = ({ directory, className }) => {
  const { t } = useI18n();
  const { git, sourceControl } = useRuntimeAPIs();
  const binding = useRepositoryBinding(directory, sourceControl);
  const gitIdentityProfiles = useGitIdentitiesStore((state) => state.profiles);
  const globalGitIdentity = useGitIdentitiesStore((state) => state.globalIdentity);
  const connectedAccountIds = useConnectedAccountIds();
  const refreshIdentityAccounts = useSourceControlAuthStore((state) => state.refreshIdentityAccounts);
  const sourceControlIdentities = useSourceControlAuthStore((state) => state.identities);
  const instanceSshHosts = React.useMemo(() => instanceSshHostsFrom(sourceControlIdentities), [sourceControlIdentities]);
  const [pending, setPending] = React.useState('');
  const [error, setError] = React.useState(false);
  const requestRef = React.useRef(0);

  React.useLayoutEffect(() => {
    requestRef.current += 1;
    setPending('');
    setError(false);
    return () => { requestRef.current += 1; };
  }, [binding.scope, git, sourceControl]);

  const read = binding.read;
  const identities = React.useMemo(
    () => selectableIdentities(gitIdentityProfiles, globalGitIdentity,
      (profile) => isCompleteIdentity(profile) && identityAccountConnected(profile, connectedAccountIds)),
    [connectedAccountIds, gitIdentityProfiles, globalGitIdentity],
  );
  const effective = read ? effectiveRepositoryBinding(read) : null;
  const primaryRemote = effective?.providers[0]?.primaryRemote
    ?? effective?.remotes[0]?.name ?? 'origin';
  const ungranted = (read?.repository.remotes ?? []).filter((remote) => remote.name !== primaryRemote
    && effective?.remotes.find((grant) => grant.name === remote.name)?.readiness !== 'ready');

  const grant = async (remoteName: string, identity: GitIdentityProfile) => {
    if (pending) return;
    const request = requestRef.current;
    const runtimeKey = getRuntimeKey();
    const isCurrent = () => requestRef.current === request && runtimeKey === getRuntimeKey();
    setPending(remoteName);
    setError(false);
    const outcome = await grantIdentityToRemote(
      { directory, identity, remoteName },
      { git, sourceControl },
    );
    if (!isCurrent()) return;
    if (outcome.status !== 'applied') setError(true);
    setPending('');
  };

  if (!ungranted.length || !git.configureTransportBinding) return null;

  return (
    <SettingsControlGroup
      title={t('gitView.remotes.title')}
      description={t('gitView.remotes.description')}
      className={cn('min-w-0', className)}
      contentClassName={SETTINGS_FIELDS_STACK_CLASS}
    >
      {ungranted.map((remote) => {
        const traits = repositoryRemoteTraits(remote);
        return (
          <div key={remote.name} className="flex min-w-0 items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate typography-ui-label text-foreground">{remote.name}</p>
              <p className={cn(SETTINGS_HELPER_CLASS, 'truncate')} title={remote.fetch.displayUrl}>
                {remote.fetch.displayUrl}
              </p>
            </div>
            <IdentityDropdown
              activeProfile={null}
              identities={identities}
              onSelect={(profile) => void grant(remote.name, profile)}
              isApplying={pending === remote.name}
              applicability={(profile) => identityApplicability(profile, traits, instanceSshHosts)}
              triggerClassName="shrink-0 border border-border"
              onOpen={() => void refreshIdentityAccounts(sourceControl, gitIdentityProfiles.map((profile) => profile.account))}
            />
          </div>
        );
      })}
      {error ? <EditorError>{t('settings.sourceControl.instance.status.operationFailed')}</EditorError> : null}
    </SettingsControlGroup>
  );
};

export const AuxiliaryBindingSettings: React.FC<SourceControlBindingSettingsProps> = ({ directory, className }) => {
  const { t } = useI18n();
  const { git, sourceControl } = useRuntimeAPIs();
  const binding = useRepositoryBinding(directory, sourceControl);
  const recovery = useGitOperationRecovery(directory, git, sourceControl);
  const [parentRemote, setParentRemote] = React.useState('');
  const [selectedRequirement, setSelectedRequirement] = React.useState('');
  const [identityChoice, setIdentityChoice] = React.useState<{ endpoint: string; id: string } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const requestRef = React.useRef(0);
  const gitIdentityProfiles = useGitIdentitiesStore((state) => state.profiles);
  const globalGitIdentity = useGitIdentitiesStore((state) => state.globalIdentity);
  const loadGitIdentityProfiles = useGitIdentitiesStore((state) => state.loadProfiles);
  const loadGlobalGitIdentity = useGitIdentitiesStore((state) => state.loadGlobalIdentity);
  const connectedAccountIds = useConnectedAccountIds();
  const refreshIdentityAccounts = useSourceControlAuthStore((state) => state.refreshIdentityAccounts);
  const sourceControlIdentities = useSourceControlAuthStore((state) => state.identities);
  const instanceSshHosts = React.useMemo(() => instanceSshHostsFrom(sourceControlIdentities), [sourceControlIdentities]);
  const repositoryAuthor = useGitIdentity(directory);
  const latest = recovery.entry?.reads.at(-1)?.operation;
  const requirements = latest?.target.operation === 'checkout-hydration'
    && latest.target.remote.name === parentRemote ? hydrationRequirements(latest) : [];
  const selected = requirements.find((entry) => JSON.stringify([entry.kind, entry.path, entry.endpoint.fingerprint]) === selectedRequirement);
  const read = binding.read;
  const remote = read?.repository.remotes.find((entry) => entry.name === parentRemote);
  const remoteBase = remote?.fetch?.displayUrl;
  const carriedLfsAddress = selected?.kind === 'lfs' && selected.path === '.' && remoteBase && !remoteBase.endsWith('.git')
    && selected.endpoint.displayUrl === `${remoteBase}.git/info/lfs` ? `${remoteBase}/info/lfs` : undefined;
  const currentGrant = selected && (read?.binding?.auxiliary.find((entry) => entry.kind === selected.kind
    && entry.endpoint.fingerprint === selected.endpoint.fingerprint)
    ?? (carriedLfsAddress ? read?.binding?.auxiliary.find((entry) => entry.kind === 'lfs' && entry.endpoint.displayUrl === carriedLfsAddress) : undefined));

  React.useLayoutEffect(() => {
    requestRef.current += 1;
    setParentRemote('');
    setSelectedRequirement('');
    setIdentityChoice(null);
    setSaving(false);
    setError(false);
    setOpen(false);
    return () => { requestRef.current += 1; };
  }, [binding.scope, git, sourceControl]);

  React.useEffect(() => {
    if (!open) return;
    void loadGitIdentityProfiles();
    void loadGlobalGitIdentity();
  }, [loadGitIdentityProfiles, loadGlobalGitIdentity, open]);

  const availableIdentities = React.useMemo(
    () => selectableIdentities(gitIdentityProfiles, globalGitIdentity,
      (identity) => isCompleteIdentity(identity) && identityAccountConnected(identity, connectedAccountIds)),
    [connectedAccountIds, gitIdentityProfiles, globalGitIdentity],
  );
  const endpointUrl = selected?.endpoint.displayUrl ?? '';
  const endpoint = React.useMemo((): RemoteTraits | null => endpointUrl ? remoteTraits(endpointUrl) : null, [endpointUrl]);
  const applicabilityOf = React.useCallback((identity: GitIdentityProfile): IdentityApplicability =>
    endpoint ? identityApplicability(identity, endpoint, instanceSshHosts) : { applicable: true }, [endpoint, instanceSshHosts]);

  const proposedIdentity = React.useMemo(() => {
    const applicable = availableIdentities.filter((identity) => applicabilityOf(identity).applicable);
    const signedAs = repositoryAuthor?.userName && repositoryAuthor.userEmail
      ? applicable.find((identity) => identity.userName === repositoryAuthor.userName
        && identity.userEmail === repositoryAuthor.userEmail)
      : undefined;
    return signedAs
      ?? applicable.find((identity) => identity.account && endpoint?.host
        && (instanceHost(identity.account.instance) === endpoint.host
          || gitRemoteHost(instanceSshHosts[identity.account.instance] ?? '') === endpoint.host))
      ?? null;
  }, [applicabilityOf, availableIdentities, endpoint, instanceSshHosts, repositoryAuthor]);
  const identity = (identityChoice?.endpoint === selected?.endpoint.fingerprint
    ? availableIdentities.find((entry) => entry.id === identityChoice?.id)
    : null) ?? proposedIdentity;
  const transport = identity ? identityTransport(identity) : null;
  const canSave = Boolean(binding.status === 'ready' && read?.binding && remote && selected
    && git.configureAuxiliaryBinding && !saving && identity && applicabilityOf(identity).applicable
    && (transport !== 'account' || identity?.account)
    && (transport !== 'ssh' || identity?.sshCredentialId));
  const [pressed, setPressed] = React.useState<'configure' | 'remove' | null>(null);
  const pendingFor = (operation: 'configure' | 'remove') => (saving && pressed === operation ? 'pending' as const : null);
  const canRemove = Boolean(binding.status === 'ready' && currentGrant && remote && git.configureAuxiliaryBinding && !saving);

  const retryHydration = async () => {
    if (!parentRemote || recovery.blocked) return;
    const action = recovery.start();
    if (!action) return;
    setError(false);
    try {
      await runCheckoutHydration({
        directory, git, sourceControl, parentRemoteName: parentRemote, onOperation: action.onOperation,
      });
    } catch (caught) {
      if (!(caught instanceof GitOperationResultError)) setError(true);
    } finally {
      action.finish();
    }
  };

  const save = async (operation: 'configure' | 'remove') => {
    if ((operation === 'configure' && !canSave) || (operation === 'remove' && !canRemove)
      || !binding.isCurrent() || !read?.binding || !remote || !selected || !git.configureAuxiliaryBinding) return;
    const request = requestRef.current;
    const runtimeKey = getRuntimeKey();
    const isCurrent = () => requestRef.current === request && runtimeKey === getRuntimeKey();
    const authority = {
      directory,
      expectedRepositoryId: read.repository.repositoryId,
      expectedRevision: read.revision,
      expectedConfigRevision: read.repository.configRevision,
      parentRemote,
      expectedParentFingerprint: remote.fetch.fingerprint,
      kind: selected.kind,
      path: selected.path,
      expectedEndpointFingerprint: selected.endpoint.fingerprint,
    };
    const intent: GitAuxiliaryBindingIntent | null = operation === 'remove'
      ? { ...authority, operation }
      : identity && auxiliaryGrantIntent(identity, authority);
    if (!intent) return;
    const mutationScope = repositoryBindingOwner.captureMutation(binding.scope, read);
    setPressed(operation);
    setSaving(true);
    setError(false);
    try {
      const result = await git.configureAuxiliaryBinding(intent);
      if (!repositoryBindingOwner.setMutationResult(mutationScope, result.binding)) {
        await repositoryBindingOwner.reconcile(mutationScope, sourceControl);
      }
    } catch {
      if (isCurrent()) setError(true);
      await repositoryBindingOwner.reconcile(mutationScope, sourceControl);
    } finally {
      mutationScope.release();
      if (isCurrent()) setSaving(false);
    }
  };

  const authorizationNeeded = Boolean(requirements.length && latest && 'error' in latest
    && latest.error.code === 'AUTHENTICATION_REQUIRED');

  const kindLabel = (kind: GitCheckoutHydrationRequirement['kind']) => t(kind === 'submodule' ? 'gitView.hydration.kind.submodule' : 'gitView.hydration.kind.lfs');

  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('min-w-0', className)}>
      <CollapsibleTrigger className="w-auto justify-start gap-1.5">
        <SettingsGroupTitle>{t('gitView.hydration.title')}</SettingsGroupTitle>
        <Icon name="arrow-down-s" className={cn('size-4 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-180')} />
      </CollapsibleTrigger>
      <CollapsibleContent>
    <SettingsControlGroup
      description={t('gitView.hydration.description')}
      className="min-w-0 pt-2"
      contentClassName={SETTINGS_FIELDS_STACK_CLASS}
    >
      <SettingsStackedField label={t('gitView.hydration.parentRemote')} controlClassName={EDITOR_CONTROL_CLASS}>
        <Select value={parentRemote} onValueChange={(value) => {
          setParentRemote(value);
          setSelectedRequirement('');
          setIdentityChoice(null);
        }} disabled={!read?.binding || saving || recovery.blocked}>
          <SelectTrigger className="w-fit max-w-[28ch]" aria-label={t('gitView.hydration.parentRemote')}>
            <SelectValue placeholder={t('settings.sourceControl.transport.remoteLabel')} />
          </SelectTrigger>
          <SelectContent>{read?.binding?.remotes.filter((entry) => entry.readiness === 'ready').map((entry) => (
            <SelectItem key={entry.name} value={entry.name}>{entry.name}</SelectItem>
          ))}</SelectContent>
        </Select>
      </SettingsStackedField>
      <GitOperationStatus entry={recovery.entry} onRefresh={() => void recovery.refresh()} onCancel={() => void recovery.cancel()} />
      {authorizationNeeded ? <p className={SETTINGS_HELPER_CLASS}>{t('gitView.hydration.authorizationNeeded')}</p> : null}
      {requirements.length ? <SettingsStackedField label={t('gitView.hydration.endpoint')} controlClassName={EDITOR_CONTROL_CLASS}>
        <Select value={selectedRequirement} onValueChange={setSelectedRequirement} disabled={saving}>
          <SelectTrigger className="w-fit max-w-[28ch]" aria-label={t('gitView.hydration.endpoint')}>
            <SelectValue placeholder={t('gitView.hydration.chooseEndpoint')}>
              {selected ? `${selected.path} · ${kindLabel(selected.kind)} · ${selected.endpoint.displayUrl}` : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>{requirements.map((entry) => {
            const key = JSON.stringify([entry.kind, entry.path, entry.endpoint.fingerprint]);
            return <SelectItem key={key} value={key}>{entry.path} · {kindLabel(entry.kind)} · {entry.endpoint.displayUrl}</SelectItem>;
          })}</SelectContent>
        </Select>
      </SettingsStackedField> : null}
      {selected ? <>
        <SettingsStackedField label={t('gitView.hydration.identity')} controlClassName={EDITOR_CONTROL_CLASS}>
          <IdentityDropdown
            activeProfile={identity}
            identities={availableIdentities}
            onSelect={(profile) => setIdentityChoice({ endpoint: selected.endpoint.fingerprint, id: profile.id })}
            isApplying={saving}
            applicability={applicabilityOf}
            triggerClassName="w-full max-w-none"
            menuAlign="start"
            onOpen={() => void refreshIdentityAccounts(sourceControl, gitIdentityProfiles.map((profile) => profile.account))}
          />
        </SettingsStackedField>
      </> : null}
      {latest?.hydration?.status === 'client-missing' ? <p role="alert" className={cn(SETTINGS_HELPER_CLASS, 'text-[var(--status-warning)]')}>
        {t('gitView.hydration.lfsMissing')}
      </p> : null}
      {error ? <EditorError>{t('settings.sourceControl.instance.status.operationFailed')}</EditorError> : null}
      <div className={EDITOR_ACTIONS_CLASS}>
        <Button size="sm" variant="outline" disabled={!parentRemote || recovery.blocked || saving} onClick={() => void retryHydration()}>
          {t('gitView.hydration.retry')}
        </Button>
        {selected ? <>
          <Button size="sm" disabled={!canSave} onClick={() => void save('configure')} aria-busy={pendingFor('configure') === 'pending'}><ButtonFeedback state={pendingFor('configure')}>{t('settings.common.actions.saveChanges')}</ButtonFeedback></Button>
          {currentGrant ? <Button size="sm" variant="destructive" disabled={!canRemove} onClick={() => void save('remove')} aria-busy={pendingFor('remove') === 'pending'}><ButtonFeedback state={pendingFor('remove')}>{t('settings.common.actions.delete')}</ButtonFeedback></Button> : null}
        </> : null}
      </div>
    </SettingsControlGroup>
      </CollapsibleContent>
    </Collapsible>
  );
};
