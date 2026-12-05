import React from 'react';

import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { SettingsCheckboxRow, SettingsControlGroup, SettingsGroupTitle, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import type { AccountKeys, NamespaceSyncState, SyncStatus } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type T = ReturnType<typeof useI18n>['t'];
type Request = AccountKeys['pendingEnrolments'][number];

const KIND_LABEL_KEYS = {
  profile: 'settings.account.storage.kind.profile',
  themes: 'settings.account.storage.kind.themes',
  'magic-prompts': 'settings.account.storage.kind.magic-prompts',
  snippets: 'settings.account.storage.kind.snippets',
  agents: 'settings.account.storage.kind.agents',
  commands: 'settings.account.storage.kind.commands',
  skills: 'settings.account.storage.kind.skills',
  plugins: 'settings.account.storage.kind.plugins',
  'skill-catalogs': 'settings.account.storage.kind.skill-catalogs',
  'opencode-config': 'settings.account.storage.kind.opencode-config',
  mcp: 'settings.account.storage.kind.mcp',
} as const satisfies Record<string, Parameters<T>[0]>;
type KnownKind = keyof typeof KIND_LABEL_KEYS;
const KIND_ORDER: readonly string[] = Object.keys(KIND_LABEL_KEYS);
const isKnownKind = (kind: string): kind is KnownKind => Object.hasOwn(KIND_LABEL_KEYS, kind);
type StatusLine = { text: string; tone: 'muted' | 'error'; busy: boolean };

const kindStateText = (t: T, state: NamespaceSyncState, message: string | null): string | null => {
  switch (state) {
    case 'dirty': return t('settings.account.storage.kindState.dirty');
    case 'conflict': return t('settings.account.storage.kindState.conflict');
    case 'needs-update': return t('settings.account.storage.kindState.needs-update');
    case 'needs-confirmation': return t('settings.account.storage.kindState.needs-confirmation');
    case 'blocked-by-policy': return t('settings.account.storage.kindState.blocked-by-policy');
    case 'retired': return t('settings.account.storage.kindState.retired');
    case 'error': return t('settings.account.storage.kindState.error', { message: message ?? '' });
    default: return null;
  }
};

const statusLine = (t: T, locale: string, sync: SyncStatus | null): StatusLine => {
  const status = sync?.status;
  if (!status) return { text: t('settings.account.storage.status.notStarted'), tone: 'muted', busy: false };
  if (status.state === 'syncing') return { text: t('settings.account.storage.status.syncing'), tone: 'muted', busy: true };
  const failed = Object.values(status.namespaces).find((namespace) => namespace.state === 'error' && namespace.error);
  if (failed?.error) return { text: t('settings.account.storage.status.error', { message: failed.error.message }), tone: 'error', busy: false };
  if (status.lastSyncedAt === null) return { text: t('settings.account.storage.status.synced'), tone: 'muted', busy: false };
  const time = new Date(status.lastSyncedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return { text: t('settings.account.storage.status.syncedAt', { time }), tone: 'muted', busy: false };
};

const JoinRequest: React.FC<{ request: Request; onApprove: (code: string) => Promise<string | null>; onDeny: () => void; busy: boolean }> = ({ request, onApprove, onDeny, busy }) => {
  const { t } = useI18n();
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const codeId = React.useId();
  const name = request.deviceName ?? t('settings.account.storage.requests.unnamed');
  return (
    <form
      className="space-y-1"
      onSubmit={(event) => {
        event.preventDefault();
        void onApprove(code).then((problem) => {
          setError(problem);
          if (!problem) setCode('');
        });
      }}
    >
      <label htmlFor={codeId} className="typography-meta text-muted-foreground">{t('settings.account.storage.requests.codeLabel', { device: name })}</label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={codeId}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="XXXX-XXXX-XXXX"
          autoComplete="off"
          spellCheck={false}
          maxLength={16}
          className="w-44 font-mono uppercase tracking-wider"
        />
        <Button size="sm" type="submit" disabled={busy || code.replace(/[\s-]/g, '').length !== 12}>{t('settings.account.storage.requests.approve')}</Button>
        <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={onDeny}>{t('settings.account.storage.requests.deny')}</Button>
      </div>
      <p className="min-h-4 typography-meta text-[var(--status-error)]">{error}</p>
    </form>
  );
};

export const ReadyStorage: React.FC<{
  keys: AccountKeys;
  sync: SyncStatus | null;
  busy: boolean;
  onApprove: (request: Request, code: string) => Promise<string | null>;
  onDeny: (request: Request) => void;
  onToggleKind: (namespace: string, enabled: boolean) => void;
  onFirstSync: (choice: 'account' | 'local') => void;
  onConfirmDeletes: (namespace: string, token: string) => void;
  onSyncNow: () => void;
  onNewKit: () => void;
  withSync: boolean;
}> = ({ keys, sync, busy, onApprove, onDeny, onToggleKind, onFirstSync, onConfirmDeletes, onSyncNow, onNewKit, withSync }) => {
  const { t, locale } = useI18n();
  const status = statusLine(t, locale, sync);
  const namespaces = sync?.status?.namespaces ?? {};
  const kinds = Object.keys(sync?.kinds ?? {}).filter(isKnownKind)
    .sort((left, right) => KIND_ORDER.indexOf(left) - KIND_ORDER.indexOf(right));
  const needsChoice = Object.values(namespaces).some((namespace) => namespace.state === 'needs-choice');

  return (
    <div className="space-y-5">
      {withSync ? <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn('flex min-w-0 items-center gap-1.5 typography-ui-label', status.tone === 'error' ? 'text-[var(--status-error)]' : 'text-foreground')}>
          {keys.keys === 'rotating' || status.busy ? <Spinner className="size-3.5" /> : null}
          <span className="truncate" title={status.text}>{keys.keys === 'rotating' ? t('settings.account.storage.rotating') : status.text}</span>
        </p>
        <Button size="sm" variant="ghost" disabled={busy || !sync?.configured} onClick={onSyncNow}>{t('settings.account.storage.syncNow')}</Button>
      </div> : <p className="typography-ui-label text-foreground">{t('settings.account.storage.phone.role')}</p>}

      {withSync && needsChoice ? (
        <div className="space-y-2 rounded-md bg-[var(--status-info-background)] p-3">
          <p className="typography-ui-label text-foreground">{t('settings.account.storage.firstSync.title')}</p>
          <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.firstSync.description')}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => onFirstSync('account')}>{t('settings.account.storage.firstSync.account')}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onFirstSync('local')}>{t('settings.account.storage.firstSync.local')}</Button>
          </div>
        </div>
      ) : null}

      {keys.pendingEnrolments.length > 0 ? (
        <SettingsControlGroup title={t('settings.account.storage.requests.title')}>
          <div className="space-y-2">
            {keys.pendingEnrolments.map((request) => (
              <JoinRequest key={request.id} request={request} busy={busy} onApprove={(code) => onApprove(request, code)} onDeny={() => onDeny(request)} />
            ))}
          </div>
        </SettingsControlGroup>
      ) : null}

      {withSync && kinds.length > 0 ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <SettingsGroupTitle>{t('settings.account.storage.kinds.title')}</SettingsGroupTitle>
            <SettingsInfoHint>{t('settings.account.storage.kinds.info')}</SettingsInfoHint>
          </div>
          <div className="grid gap-x-6 gap-y-1 @xl:grid-cols-2">
            {kinds.map((kind) => {
              const enabled = sync?.kinds[kind]?.enabled ?? false;
              const state = namespaces[kind];
              const note = enabled && state ? kindStateText(t, state.state, state.error?.message ?? null) : null;
              return (
                <SettingsCheckboxRow
                  key={kind}
                  checked={enabled}
                  disabled={busy || state?.state === 'blocked-by-policy'}
                  onChange={(value) => onToggleKind(kind, value)}
                  label={t(KIND_LABEL_KEYS[kind])}
                  description={note}
                  footer={enabled && state?.pendingDeletes ? (
                    <Button size="xs" variant="outline" disabled={busy} onClick={() => state.pendingDeletes && onConfirmDeletes(kind, state.pendingDeletes.token)}>
                      {t('settings.account.storage.kindState.confirmDeletes', { count: state.pendingDeletes.keys.length })}
                    </Button>
                  ) : undefined}
                />
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="space-y-1">
        <SettingsGroupTitle>{t('settings.account.storage.devices.title')}</SettingsGroupTitle>
        <p className="typography-meta text-muted-foreground">
          {keys.devices.map((device, index) => (
            <React.Fragment key={device.id}>
              {index > 0 ? <span aria-hidden="true"> · </span> : null}
              <span className={device.current ? 'text-foreground' : undefined}>
                {device.name ?? device.id}{device.current ? ` (${t('settings.account.storage.devices.current')})` : ''}
              </span>
            </React.Fragment>
          ))}
        </p>
      </div>

      {withSync ? <div className="flex items-center gap-1.5">
        <Button size="sm" variant="ghost" disabled={busy || keys.keys !== 'ready'} onClick={onNewKit}>{t('settings.account.storage.newKit')}</Button>
        <SettingsInfoHint>{t('settings.account.storage.newKit.info')}</SettingsInfoHint>
      </div> : null}
    </div>
  );
};
