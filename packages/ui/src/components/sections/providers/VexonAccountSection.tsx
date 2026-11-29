import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { notifyCredentialChanged } from '@/lib/opencode/integration-catalog';
import { refreshKnownProviderDirectories } from '@/stores/config/providers';
import { useVexonCredentialIds } from '@/hooks/useVexonCredentialIds';
import { PresetProviderSignIn } from './PresetProviderSignIn';

export const VexonAccountSection: React.FC<{
  directory: string | null;
  onChanged: () => void;
}> = ({ directory, onChanged }) => {
  const { t } = useI18n();
  const { ids, refresh } = useVexonCredentialIds(directory);
  const [busy, setBusy] = React.useState(false);

  const signOut = async () => {
    setBusy(true);
    const sdk = opencodeClient.getSdkClient();
    try {
      for (const credentialID of ids) {
        await sdk.credential.remove({ credentialID });
      }
      notifyCredentialChanged();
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

  const signedIn = ids.length > 0;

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
          <Button variant="outline" size="xs" className="!font-normal" disabled={busy} onClick={() => void signOut()}>
            {busy ? <Icon name="loader-4" className="size-3.5 animate-spin" /> : null}
            {t('settings.providers.vexonAccount.signOut')}
          </Button>
        ) : null}
      </div>

      {signedIn ? null : (
        <PresetProviderSignIn
          directory={directory}
          requireSpecificProvider={false}
          onConnected={() => {
            void refresh();
            onChanged();
          }}
        />
      )}
    </section>
  );
};
