import React from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { SettingsSection, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { EnvironmentVariablesEditor } from '@/components/sections/shared/EnvironmentVariablesEditor';
import { SavedSecretsList } from '@/components/sections/shared/SavedSecretsList';
import { useAnswerOrder } from '@/hooks/useAnswerOrder';
import { useSettledSideRelay } from '@/hooks/useSettledSideRelay';
import { fetchUserEnvironment, isSecretExists, isSecretRouteChange, secretUpdate, updateUserEnvironment, type EnvironmentUpdate, type UserEnvironment } from '@/lib/environmentApi';
import { restartOpenCodeWithFeedback } from '@/lib/restartOpenCode';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useSharedOpenCodeService } from '@/hooks/useSharedOpenCodeService';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';
import { SideRelayError } from '@/lib/relay/side-relay';
import { sideRelayFailureText } from '@/lib/relay/side-relay-text';
import { useI18n } from '@/lib/i18n';

type LoadState =
  | { state: 'loading' }
  | ({ state: 'ready' } & UserEnvironment)
  | { state: 'failed' };

export const EnvironmentVariablesSettings: React.FC = () => {
  const { t } = useI18n();
  const enterpriseMode = useEnterpriseMode();
  const connectedToSharedService = useSharedOpenCodeService();
  const [load, setLoad] = React.useState<LoadState>({ state: 'loading' });
  const [changed, setChanged] = React.useState(false);
  const [restarting, setRestarting] = React.useState(false);
  const order = useAnswerOrder('user');
  const showEnvironment = React.useCallback((environment: UserEnvironment) => setLoad({ state: 'ready', ...environment }), []);

  const read = React.useCallback(() => {
    order.read(fetchUserEnvironment, showEnvironment, (keepsView) => {
      if (keepsView) toast.error(t('settings.environment.editor.loadFailed'));
      else setLoad({ state: 'failed' });
    });
  }, [order, showEnvironment, t]);

  React.useEffect(() => {
    read();
    return subscribeRuntimeEndpointChanged(read);
  }, [read]);

  const secretRoute = load.state === 'ready' ? load.secretRoute : null;
  const sideRelay = useSettledSideRelay(load.state === 'ready' ? load.sideRelay : null);
  const save = React.useCallback(async (update: Pick<EnvironmentUpdate, 'variables' | 'secrets' | 'onlyNewSecrets'>): Promise<boolean> => {
    try {
      await order.save(() => updateUserEnvironment(update, { secretRoute: secretRoute ?? (() => false), sideRelay }), showEnvironment);
      if (update.variables) setChanged(true);
      return true;
    } catch (error) {
      if (isSecretExists(error)) {
        toast.error(t('settings.environment.secrets.alreadySaved', { name: Object.keys(update.secrets ?? {}).join(', ') }));
        order.refresh();
      } else if (isSecretRouteChange(error) && update.secrets) toast.error(t('settings.environment.secrets.connectionChanged'));
      else if (error instanceof SideRelayError) {
        const { title, description } = sideRelayFailureText(error, 'settings.environment.secrets.saveFailed');
        toast.error(t(title), { description: order.isOpen() ? t(description) : undefined });
        if (error.reason === 'unconfirmed') order.refresh();
      } else toast.error(t(update.secrets ? 'settings.environment.secrets.saveFailed' : 'settings.environment.editor.saveFailed'), { description: error instanceof Error ? error.message : undefined });
      return false;
    }
  }, [order, secretRoute, showEnvironment, sideRelay, t]);

  const handleRestart = React.useCallback(async () => {
    setRestarting(true);
    try {
      if (await restartOpenCodeWithFeedback(t)) setChanged(false);
    } finally {
      setRestarting(false);
    }
  }, [t]);

  return (
    <SettingsSection
      title={t('settings.environment.user.title')}
      info={t('settings.environment.user.info')}
      settingsItem="general.environment-variables"
    >
      <div className="space-y-3">
        {enterpriseMode ? (
          <p className={SETTINGS_HELPER_CLASS}>{t('settings.environment.user.enterpriseNote')}</p>
        ) : null}
        {load.state === 'failed' ? (
          <p className="typography-meta text-[var(--status-error)]">{t('settings.environment.editor.loadFailed')}</p>
        ) : (
          <>
            <EnvironmentVariablesEditor
              names={load.state === 'ready' ? load.names : null}
              disabled={load.state !== 'ready'}
              onSet={(name, value) => save({ variables: { [name]: value } })}
              onRemove={(name) => save({ variables: { [name]: null } })}
            />
            <SavedSecretsList
              names={load.state === 'ready' ? load.secrets : null}
              disabled={load.state !== 'ready'}
              canSave={load.state === 'ready' ? load.canSaveSecrets : false}
              secretRoute={secretRoute}
              sideRelay={sideRelay}
              onSet={(name, value, entry) => save(secretUpdate(name, value, entry))}
              onRemove={(name) => save({ secrets: { [name]: null } })}
            />
          </>
        )}
        {changed && !enterpriseMode ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className={SETTINGS_HELPER_CLASS}>
              {t(connectedToSharedService ? 'settings.environment.user.sharedServiceNote' : 'settings.environment.user.restartNote')}
            </p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void handleRestart()}
              disabled={restarting}
              className="shrink-0 !font-normal"
            >
              {restarting
                ? t('settings.openchamber.opencodeCli.actions.restartingOpenCode')
                : t('settings.openchamber.opencodeCli.actions.restart')}
            </Button>
          </div>
        ) : null}
      </div>
    </SettingsSection>
  );
};
