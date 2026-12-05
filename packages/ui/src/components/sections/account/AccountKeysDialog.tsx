import React from 'react';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cancelAccountKeysPrompt, useAccountKeysPromptStore } from '@/lib/account/accountKeysPrompt';
import { useI18n } from '@/lib/i18n';

import { AccountKeysPanel } from './AccountKeysPanel';

export const AccountKeysDialog: React.FC = () => {
  const { t } = useI18n();
  const prompt = useAccountKeysPromptStore((state) => state.prompt);
  return (
    <Dialog open={prompt !== null} onOpenChange={(open) => { if (!open) cancelAccountKeysPrompt(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{prompt?.need === 'setup' ? t('settings.account.machines.keys.setupTitle') : t('settings.account.machines.keys.enrolmentTitle')}</DialogTitle>
        </DialogHeader>
        {prompt ? <AccountKeysPanel key={`${prompt.accountId}:${prompt.need}`} prompt={prompt} /> : null}
      </DialogContent>
    </Dialog>
  );
};
