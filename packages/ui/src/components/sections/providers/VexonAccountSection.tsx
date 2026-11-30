import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { notifyCredentialChanged } from '@/lib/opencode/integration-catalog';
import { refreshKnownProviderDirectories } from '@/stores/config/providers';
import { useVexonCredentialIds } from '@/hooks/useVexonCredentialIds';
import {
  formatVexonBalance,
  useVexonBillingStore,
} from '@/stores/useVexonBillingStore';
import { PresetProviderSignIn } from './PresetProviderSignIn';
import { useShallow } from 'zustand/react/shallow';

export const VexonAccountSection: React.FC<{
  directory: string | null;
  onChanged: () => void;
}> = ({ directory, onChanged }) => {
  const { t } = useI18n();
  const { ids, refresh } = useVexonCredentialIds(directory);
  const [busy, setBusy] = React.useState(false);
  const {
    balance,
    balanceUnit,
    balanceCurrency,
    isLoadingBalance,
    loadBalance,
    loadPricing,
    resetBalance,
  } = useVexonBillingStore(useShallow((state) => ({
    balance: state.balance,
    balanceUnit: state.balanceUnit,
    balanceCurrency: state.balanceCurrency,
    isLoadingBalance: state.isLoadingBalance,
    loadBalance: state.loadBalance,
    loadPricing: state.loadPricing,
    resetBalance: state.resetBalance,
  })));

  const signedIn = ids.length > 0;

  React.useEffect(() => {
    if (signedIn) {
      void loadBalance();
      void loadPricing();
    }
  }, [signedIn, loadBalance, loadPricing]);

  const signOut = async () => {
    setBusy(true);
    const sdk = opencodeClient.getSdkClient();
    try {
      for (const credentialID of ids) {
        await sdk.credential.remove({ credentialID });
      }
      notifyCredentialChanged();
      resetBalance();
      await refresh();
      await refreshKnownProviderDirectories('vexon:signOut').catch(() => undefined);
      onChanged();
      toast.success(t('settings.providers.vexonAccount.toast.signedOut'));
    } catch (error) {
      console.error('Failed to sign out of Vexon:', error);
      toast.error(t('settings.providers.vexonAccount.toast.signOutFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4" data-settings-item="providers.vexonAccount">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="typography-settings-section-title text-foreground">
            {t('settings.providers.vexonAccount.title')}
          </h2>
          <p className="typography-settings-description text-muted-foreground">
            {signedIn
              ? t('settings.providers.vexonAccount.signedIn')
              : t('settings.providers.vexonAccount.signedOut')}
          </p>
        </div>
        {signedIn ? (
          <div className="flex items-center gap-2">
            {balance !== null ? (
              <Button
                variant="outline"
                size="xs"
                className="!font-normal gap-1.5 tabular-nums"
                disabled={isLoadingBalance}
                onClick={() => {
                  void loadBalance();
                  void loadPricing({ refresh: true });
                }}
              >
                <Icon name="money-dollar-circle" className="size-3.5" />
                {formatVexonBalance(balance, balanceUnit, balanceCurrency)}
              </Button>
            ) : null}
            <Button variant="outline" size="xs" className="!font-normal" disabled={busy} onClick={() => void signOut()}>
              {busy ? <Icon name="loader-4" className="size-3.5 animate-spin" /> : null}
              {t('settings.providers.vexonAccount.signOut')}
            </Button>
          </div>
        ) : null}
      </div>

      {signedIn ? null : (
        <PresetProviderSignIn
          directory={directory}
          requireSpecificProvider={false}
          onConnected={() => {
            void refresh();
            void loadBalance();
            void loadPricing({ refresh: true });
            onChanged();
          }}
        />
      )}
    </section>
  );
};
