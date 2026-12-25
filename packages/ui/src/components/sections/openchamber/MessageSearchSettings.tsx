import React from 'react';

import { Button } from '@/components/ui/button';
import {
  SETTINGS_HELPER_CLASS,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsInset,
  SettingsSection,
} from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { formatCount, getCurrentIntlLocale } from '@/lib/i18n/intl';
import {
  deleteMessageSearchIndex,
  readMessageSearchStatus,
  type MessageSearchServerStatus,
} from '@/lib/messageSearch';
import { useUIStore } from '@/stores/useUIStore';

const STATUS_POLL_MS = 2_000;

type StatusView =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; status: MessageSearchServerStatus };

const isSettled = (status: MessageSearchServerStatus, enabled: boolean): boolean => {
  if (status.state === 'unsupported' || status.state === 'failed') return true;
  if (!enabled) return status.state === 'off';
  return status.state === 'on' && status.index?.backfill.state === 'done';
};

const formatSize = (bytes: number): string => {
  const megabytes = bytes / 1_000_000;
  return new Intl.NumberFormat(getCurrentIntlLocale(), {
    style: 'unit',
    unit: 'megabyte',
    maximumFractionDigits: megabytes < 10 ? 1 : 0,
  }).format(megabytes);
};

export const MessageSearchSettings: React.FC = () => {
  const { t } = useI18n();
  const enabled = useUIStore((state) => state.messageSearchEnabled);
  const setEnabled = useUIStore((state) => state.setMessageSearchEnabled);
  const [view, setView] = React.useState<StatusView>({ kind: 'loading' });
  const [working, setWorking] = React.useState(false);
  const [rebuilds, setRebuilds] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = () => {
      readMessageSearchStatus(controller.signal)
        .then((status) => {
          if (controller.signal.aborted) return;
          setView({ kind: 'ready', status });
          if (!isSettled(status, enabled)) timer = setTimeout(poll, STATUS_POLL_MS);
        })
        .catch(() => {
          if (!controller.signal.aborted) setView({ kind: 'error' });
        });
    };
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, rebuilds]);

  const handleDelete = React.useCallback(() => {
    setWorking(true);
    deleteMessageSearchIndex()
      .then((status) => {
        setView({ kind: 'ready', status });
        setRebuilds((count) => count + 1);
      })
      .catch(() => setView({ kind: 'error' }))
      .finally(() => setWorking(false));
  }, []);

  const status = view.kind === 'ready' ? view.status : null;
  const unsupported = status?.state === 'unsupported';
  const size = formatSize(status?.sizeBytes ?? 0);

  let statusText: string;
  if (view.kind === 'loading') statusText = t('settings.openchamber.messageSearch.status.loading');
  else if (view.kind === 'error') statusText = t('settings.openchamber.messageSearch.status.error');
  else if (view.status.state === 'unsupported') statusText = t('settings.openchamber.messageSearch.status.unsupported');
  else if (!enabled) {
    statusText = view.status.sizeBytes > 0
      ? t('settings.openchamber.messageSearch.status.offWithFile', { size })
      : t('settings.openchamber.messageSearch.status.off');
  } else if (view.status.state === 'failed') statusText = t('settings.openchamber.messageSearch.status.failed');
  else if (view.status.state === 'on' && view.status.index?.backfill.state === 'running') {
    statusText = t('settings.openchamber.messageSearch.status.indexing', {
      done: formatCount(view.status.index.backfill.done),
      total: formatCount(view.status.index.backfill.total),
      size,
    });
  } else if (view.status.state === 'on' && view.status.index) {
    statusText = t('settings.openchamber.messageSearch.status.ready', {
      sessions: formatCount(view.status.index.sessions),
      messages: formatCount(view.status.index.messages),
      size,
    });
  } else {
    statusText = t('settings.openchamber.messageSearch.status.loading');
  }

  return (
    <SettingsSection title={t('settings.openchamber.messageSearch.title')} settingsItem="chat.message-search">
      <SettingsCheckboxRow
        settingsItem="chat.message-search-enabled"
        checked={enabled}
        onChange={setEnabled}
        disabled={unsupported}
        label={t('settings.openchamber.messageSearch.field.enabled')}
        ariaLabel={t('settings.openchamber.messageSearch.field.enabled')}
        info={t('settings.openchamber.messageSearch.field.enabledInfo')}
      />
      <SettingsInset>
        <SettingsFieldRow label={t('settings.openchamber.messageSearch.field.index')}>
          {enabled ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="!font-normal"
              onClick={handleDelete}
              disabled={working || (status?.state !== 'on' && status?.state !== 'failed')}
            >
              {working ? t('settings.openchamber.messageSearch.actions.working') : t('settings.openchamber.messageSearch.actions.rebuild')}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="!font-normal"
              onClick={handleDelete}
              disabled={working || !status || status.state === 'on' || status.sizeBytes === 0}
            >
              {working ? t('settings.openchamber.messageSearch.actions.working') : t('settings.openchamber.messageSearch.actions.delete')}
            </Button>
          )}
        </SettingsFieldRow>
        <p className={SETTINGS_HELPER_CLASS} aria-live="polite">{statusText}</p>
      </SettingsInset>
    </SettingsSection>
  );
};
