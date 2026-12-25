import React from 'react';
import { Icon } from '@/components/icon/Icon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { SourceControlAuthAccount, SourceControlAuthStatus, SourceControlIdentity } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { cn } from '@/lib/utils';
import { getManagedCredentialSourceLabelKey } from '@/lib/source-control/identity';
import { useSourceControlProvider } from '@/lib/source-control/providers/registry';
import { useSourceControlAuthEntry, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { ProviderIcon } from './ProviderIcon';

const AVATAR_CLASS = 'flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--foreground)_10%,transparent)]';


/**
 * The connected account of the project's host: an avatar, and a switcher when
 * more than one account is signed in (OAuth, token and CLI logins). Renders
 * nothing while that host is disconnected — connecting happens in Settings →
 * Integrations.
 */
export const SourceControlAccountControl: React.FC<{ identity: SourceControlIdentity; directory?: string }> = ({
  identity,
  directory,
}) => {
  const { t } = useI18n();
  const { sourceControl } = useRuntimeAPIs();
  const scope = nodeIdOfLocation(directory) ? directory : undefined;
  const scopedIdentity = React.useMemo(() => ({ ...identity, directory: scope }), [identity, scope]);
  const entry = useSourceControlAuthEntry(scopedIdentity);
  const descriptor = useSourceControlProvider(identity.provider);
  const provider = descriptor.label;
  const status: SourceControlAuthStatus | null = entry?.status ?? null;
  const setStatus = useSourceControlAuthStore((state) => state.setStatus);
  const [isSwitching, setIsSwitching] = React.useState(false);

  const switchAccount = React.useCallback(async (accountId: string) => {
    if (!accountId || isSwitching) return;
    setIsSwitching(true);
    try {
      setStatus(scopedIdentity, await sourceControl.authActivate(identity, accountId, scope), accountId);
    } catch (error) {
      console.error('Failed to switch source control account:', error);
    } finally {
      setIsSwitching(false);
    }
  }, [identity, isSwitching, scope, scopedIdentity, setStatus, sourceControl]);

  if (status?.status !== 'connected') {
    return null;
  }

  const login = status.user.username || null;
  const avatarUrl = status.user.avatarUrl ?? null;
  const accounts: SourceControlAuthAccount[] = status.accounts;
  const title = login ? t('header.sourceControl.connectedWithLogin', { login, provider }) : t('header.sourceControl.connected', { provider });
  const avatar = avatarUrl ? (
    <img
      src={avatarUrl}
      alt={login ? t('header.sourceControl.avatarWithLogin', { login }) : t('header.sourceControl.avatar', { provider })}
      className="h-full w-full object-cover"
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <ProviderIcon descriptor={descriptor} variant="fill" className="h-3.5 w-3.5 text-foreground" />
  );

  if (accounts.length <= 1) {
    return (
      <div className={AVATAR_CLASS} title={title}>
        {avatar}
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(AVATAR_CLASS, 'oc-control-focus p-0 outline-none transition-[filter] hover:brightness-110 disabled:opacity-50')}
          title={title}
          disabled={isSwitching}
          aria-busy={isSwitching}
        >
          {avatar}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          {t('header.sourceControl.accountsTitle', { provider })}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {accounts.map((account) => {
          const accountUser = account.user;
          const isCurrent = Boolean(account.current);
          const sourceLabel = t(getManagedCredentialSourceLabelKey(account.source ?? 'oauth'));
          return (
            <DropdownMenuItem
              key={account.id}
              className="gap-2"
              disabled={isSwitching}
              onSelect={() => {
                if (!isCurrent) {
                  void switchAccount(account.id);
                }
              }}
            >
              {accountUser?.avatarUrl ? (
                <img
                  src={accountUser.avatarUrl}
                  alt={accountUser.username ? t('header.sourceControl.avatarWithLogin', { login: accountUser.username }) : t('header.sourceControl.avatar', { provider })}
                  className="h-6 w-6 rounded-full object-cover"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--foreground)_10%,transparent)]">
                  <ProviderIcon descriptor={descriptor} variant="fill" className="h-3 w-3 text-muted-foreground" />
                </div>
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate typography-ui-label text-foreground">
                  {accountUser?.name?.trim() || accountUser.username || descriptor.label}
                </span>
                {accountUser.username ? (
                  <span className="truncate typography-micro text-muted-foreground">
                    <span className="font-mono">{accountUser.username}</span>
                    <span className="mx-1">·</span>
                    <span>{sourceLabel}</span>
                  </span>
                ) : null}
              </span>
              {isCurrent ? <Icon name="check" className="h-4 w-4 text-foreground" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
