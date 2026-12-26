import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { SettingsCheckboxRow, SettingsGroupTitle } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { BusyButton } from '@/components/sections/BusyButton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { NamespaceSyncState, SyncStatus } from '@/lib/account/storage';
import { KIND_LABEL_KEYS, SYNC_KIND_GROUPS } from '@/lib/account/syncKinds';
import { useI18n } from '@/lib/i18n';

import { SyncItemLists } from './SyncItemLists';

type T = ReturnType<typeof useI18n>['t'];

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

export type SyncKindActions = {
  onToggle: (namespace: string, enabled: boolean) => void;
  onConfirmDeletes: (namespace: string, token: string) => void;
  onRetire: (namespace: string, retired: boolean) => void;
  onResolve: (key: string, title: string) => void;
};

const KindMenu: React.FC<{ label: string; disabled: boolean; onRemove: () => void }> = ({ label, disabled, onRemove }) => {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className="size-5"
          disabled={disabled}
          aria-label={t('settings.account.storage.kind.more', { kind: label })}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Icon name="more" className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-fit">
        <DropdownMenuItem variant="destructive" onClick={(event) => { event.stopPropagation(); onRemove(); }}>
          {t('settings.account.storage.kind.remove')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const SyncKinds: React.FC<{ sync: SyncStatus; busy: boolean; actions: SyncKindActions }> = ({ sync, busy, actions }) => {
  const { t } = useI18n();
  const namespaces = sync.status?.namespaces ?? {};
  const present = new Set(Object.keys(sync.kinds));
  const groups = SYNC_KIND_GROUPS.map((group) => ({ ...group, kinds: group.kinds.filter((kind) => present.has(kind)) })).filter((group) => group.kinds.length > 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <SettingsGroupTitle>{t('settings.account.storage.kinds.title')}</SettingsGroupTitle>
        <SettingsInfoHint>{t('settings.account.storage.kinds.info')}</SettingsInfoHint>
      </div>
      {groups.map((group) => (
        <div key={group.title} className="space-y-1">
          <p className="typography-meta text-muted-foreground">{t(group.title)}</p>
          <div className="grid gap-x-6 gap-y-1 @xl:grid-cols-2">
            {group.kinds.map((kind) => {
              const enabled = sync.kinds[kind]?.enabled ?? false;
              const state = namespaces[kind];
              const retired = state?.state === 'retired';
              const blocked = state?.state === 'blocked-by-policy';
              const label = t(KIND_LABEL_KEYS[kind]);
              const note = (enabled || retired) && state ? kindStateText(t, state.state, state.error?.message ?? null) : null;
              const conflicts = enabled && kind === 'plans' ? state?.conflicts ?? [] : [];
              const hasLists = enabled && state ? state.deferred.length > 0 || state.skipped.length > 0 : false;
              const footer = retired || conflicts.length > 0 || (enabled && state?.pendingDeletes) || hasLists ? (
                <div className="space-y-1">
                  {retired ? (
                    <BusyButton size="sm" variant="outline" busy={busy} onClick={() => actions.onRetire(kind, false)}>{t('settings.account.storage.kind.bringBack')}</BusyButton>
                  ) : null}
                  {enabled && state?.pendingDeletes ? (
                    <BusyButton size="sm" variant="outline" busy={busy} onClick={() => state.pendingDeletes && actions.onConfirmDeletes(kind, state.pendingDeletes.token)}>
                      {t('settings.account.storage.kindState.confirmDeletes', { count: state.pendingDeletes.keys.length })}
                    </BusyButton>
                  ) : null}
                  {conflicts.map((conflict) => (
                    <div key={conflict.key} className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate typography-meta text-foreground" title={conflict.title}>{conflict.title}</span>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => actions.onResolve(conflict.key, conflict.title)}>
                        {t('settings.account.storage.conflict.open')}
                      </Button>
                    </div>
                  ))}
                  {hasLists && state ? <SyncItemLists deferred={state.deferred} skipped={state.skipped} /> : null}
                </div>
              ) : undefined;
              return (
                <SettingsCheckboxRow
                  key={kind}
                  checked={enabled && !retired}
                  disabled={busy || blocked || retired}
                  onChange={(value) => actions.onToggle(kind, value)}
                  label={label}
                  labelAccessory={!retired && !blocked ? <KindMenu label={label} disabled={busy} onRemove={() => actions.onRetire(kind, true)} /> : undefined}
                  description={note}
                  footer={footer}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};
