import React from 'react';
import { BusyButton } from '@/components/sections/BusyButton';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { EnvironmentVariablesEditor } from '@/components/sections/shared/EnvironmentVariablesEditor';
import { SavedSecretsList } from '@/components/sections/shared/SavedSecretsList';
import {
  SettingsCheckboxRow,
  SettingsSection,
  SETTINGS_FIELD_LABEL_CLASS,
  SETTINGS_HELPER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { useAnswerOrder } from '@/hooks/useAnswerOrder';
import { useSettledSideRelay } from '@/hooks/useSettledSideRelay';
import {
  fetchProjectEnvironment,
  isSecretExists,
  isSecretRouteChange,
  reloadProjectEnvironment,
  secretUpdate,
  updateProjectEnvironment,
  type EnvironmentCommandStatus,
  type EnvironmentUpdate,
  type ProjectEnvironment,
} from '@/lib/environmentApi';
import type { ProjectRef } from '@/lib/openchamberConfig';
import { SideRelayError } from '@/lib/relay/side-relay';
import { sideRelayFailureText } from '@/lib/relay/side-relay-text';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';

type LoadState =
  | { state: 'loading' }
  | { state: 'ready'; environment: ProjectEnvironment }
  | { state: 'failed' };

const failureKey = (reason: string): I18nKey => {
  switch (reason) {
    case 'timeout': return 'settings.projects.environment.status.timeout';
    case 'unrecognized-output': return 'settings.projects.environment.status.unrecognizedOutput';
    case 'spawn': return 'settings.projects.environment.status.spawn';
    case 'output-too-large': return 'settings.projects.environment.status.outputTooLarge';
    default: return 'settings.projects.environment.status.failed';
  }
};

const useStatusText = (status: EnvironmentCommandStatus | null): string | null => {
  const { t } = useI18n();
  if (!status) return null;
  if (status.state === 'applied') {
    return status.count === 1
      ? t('settings.projects.environment.status.appliedSingle')
      : t('settings.projects.environment.status.appliedPlural', { count: status.count });
  }
  if (status.reason === 'exit') {
    return status.exitCode === null || status.exitCode === undefined
      ? t('settings.projects.environment.status.stopped')
      : t('settings.projects.environment.status.exitCode', { code: status.exitCode });
  }
  return t(failureKey(status.reason));
};

export const ProjectEnvironmentSection: React.FC<{ projectRef: ProjectRef }> = ({ projectRef }) => (
  <ProjectEnvironmentSettings key={projectRef.id} projectRef={projectRef} />
);

const ProjectEnvironmentSettings: React.FC<{ projectRef: ProjectRef }> = ({ projectRef }) => {
  const { t } = useI18n();
  const enterpriseMode = useEnterpriseMode();
  const [load, setLoad] = React.useState<LoadState>({ state: 'loading' });
  const [commandDraft, setCommandDraft] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const order = useAnswerOrder(`project:${projectRef.id}`);
  const loadedCommand = React.useRef<string | null>(null);

  const applyEnvironment = React.useCallback((environment: ProjectEnvironment, keepEditedDraft: boolean) => {
    const previous = loadedCommand.current;
    loadedCommand.current = environment.command ?? '';
    setLoad({ state: 'ready', environment });
    setCommandDraft((draft) => (keepEditedDraft && previous !== null && draft.trim() !== previous ? draft : environment.command ?? ''));
  }, []);

  const read = React.useCallback(() => {
    order.read(() => fetchProjectEnvironment(projectRef.id), (environment) => applyEnvironment(environment, true), (keepsView) => {
      if (keepsView) toast.error(t('settings.environment.editor.loadFailed'));
      else setLoad({ state: 'failed' });
    });
  }, [applyEnvironment, order, projectRef.id, t]);

  const runCommand = React.useCallback(
    () => order.write(() => reloadProjectEnvironment(projectRef.id), (environment) => applyEnvironment(environment, false)),
    [applyEnvironment, order, projectRef.id],
  );

  React.useEffect(() => {
    read();
    return subscribeRuntimeEndpointChanged(read);
  }, [read]);

  const secretRoute = load.state === 'ready' ? load.environment.secretRoute : null;
  const sideRelay = useSettledSideRelay(load.state === 'ready' ? load.environment.sideRelay : null);
  const save = React.useCallback(async (patch: EnvironmentUpdate): Promise<boolean> => {
    try {
      await order.save(() => updateProjectEnvironment(projectRef.id, patch, { secretRoute: secretRoute ?? (() => false), sideRelay }), (environment) => applyEnvironment(environment, patch.command === undefined));
      return true;
    } catch (error) {
      if (isSecretExists(error)) {
        toast.error(t('settings.environment.secrets.alreadySaved', { name: Object.keys(patch.secrets ?? {}).join(', ') }));
        order.refresh();
      } else if (isSecretRouteChange(error) && patch.secrets) toast.error(t('settings.environment.secrets.connectionChanged'));
      else if (error instanceof SideRelayError) {
        const { title, description } = sideRelayFailureText(error, 'settings.environment.secrets.saveFailed');
        toast.error(t(title), { description: order.isOpen() ? t(description) : undefined });
        if (error.reason === 'unconfirmed') order.refresh();
      } else toast.error(t(patch.secrets ? 'settings.environment.secrets.saveFailed' : 'settings.environment.editor.saveFailed'), { description: error instanceof Error ? error.message : undefined });
      return false;
    }
  }, [applyEnvironment, order, projectRef.id, secretRoute, sideRelay, t]);

  const storedCommand = load.state === 'ready' ? load.environment.command ?? '' : '';
  const commandChanged = commandDraft.trim() !== storedCommand;

  const handleSaveCommand = async () => {
    setBusy(true);
    try {
      const saved = await save({ command: commandDraft.trim() || null });
      if (saved && commandDraft.trim() && order.isOpen()) await runCommand();
    } catch {
      toast.error(t('settings.projects.environment.runFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleRunAgain = async () => {
    setBusy(true);
    try {
      await runCommand();
    } catch {
      toast.error(t('settings.projects.environment.runFailed'));
    } finally {
      setBusy(false);
    }
  };

  const status = load.state === 'ready' ? load.environment.status : null;
  const statusText = useStatusText(status);
  const disabled = load.state !== 'ready' || busy;

  return (
    <SettingsSection
      title={t('settings.projects.environment.title')}
      info={t(enterpriseMode ? 'settings.projects.environment.infoEnterprise' : 'settings.projects.environment.info')}
      settingsItem="projects.environment"
    >
      {load.state === 'failed' ? (
        <p className="typography-meta text-[var(--status-error)]">{t('settings.environment.editor.loadFailed')}</p>
      ) : (
        <div className="space-y-6">
          <EnvironmentVariablesEditor
            names={load.state === 'ready' ? load.environment.names : null}
            disabled={load.state !== 'ready'}
            onSet={(name, value) => save({ variables: { [name]: value } })}
            onRemove={(name) => save({ variables: { [name]: null } })}
          />

          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <span className={SETTINGS_FIELD_LABEL_CLASS}>{t('settings.projects.environment.command.label')}</span>
              <SettingsInfoHint>{t('settings.projects.environment.command.info')}</SettingsInfoHint>
            </div>
            <form
              className="flex w-full max-w-[32rem] flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void handleSaveCommand();
              }}
            >
              <Input
                value={commandDraft}
                onChange={(event) => setCommandDraft(event.target.value)}
                placeholder="direnv export json"
                aria-label={t('settings.projects.environment.command.label')}
                disabled={disabled}
                className="min-w-0 flex-1 font-mono text-xs"
              />
              {commandChanged ? (
                <BusyButton type="submit" size="sm" busy={disabled} pending={busy} className="shrink-0">
                  {t('settings.environment.editor.save')}
                </BusyButton>
              ) : storedCommand ? (
                <BusyButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleRunAgain()}
                  busy={disabled}
                  className="shrink-0"
                >
                  {t('settings.projects.environment.command.runAgain')}
                </BusyButton>
              ) : null}
            </form>
            {storedCommand && statusText ? (
              <p
                className={status?.state === 'failed'
                  ? 'typography-meta text-[var(--status-error)]'
                  : SETTINGS_HELPER_CLASS}
              >
                {statusText}
              </p>
            ) : null}
          </div>

          {enterpriseMode ? null : (
            <SettingsCheckboxRow
              checked={load.state === 'ready' ? load.environment.agents : true}
              onChange={(checked) => void save({ agents: checked })}
              label={t('settings.projects.environment.agents.label')}
              description={t('settings.projects.environment.agents.description')}
              disabled={disabled}
            />
          )}

          <SavedSecretsList
            names={load.state === 'ready' ? load.environment.secrets : null}
            disabled={disabled}
            canSave={load.state === 'ready' ? load.environment.canSaveSecrets : false}
            secretRoute={secretRoute}
            sideRelay={sideRelay}
            onSet={(name, value, entry) => save(secretUpdate(name, value, entry))}
            onRemove={(name) => save({ secrets: { [name]: null } })}
          />
        </div>
      )}
    </SettingsSection>
  );
};
