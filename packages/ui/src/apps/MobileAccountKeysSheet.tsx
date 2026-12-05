import React from 'react';

import { AccountKeysPanel } from '@/components/sections/account/AccountKeysPanel';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { cancelAccountKeysPrompt, useAccountKeysPromptStore } from '@/lib/account/accountKeysPrompt';
import { useI18n } from '@/lib/i18n';

export const MobileAccountKeysSheet: React.FC = () => {
  const { t } = useI18n();
  const prompt = useAccountKeysPromptStore((state) => state.prompt);
  return (
    <MobileOverlayPanel
      open={prompt !== null}
      title={prompt?.need === 'setup' ? t('settings.account.machines.keys.setupTitle') : t('settings.account.machines.keys.enrolmentTitle')}
      onClose={cancelAccountKeysPrompt}
    >
      {prompt ? <div className="px-1 pb-1"><AccountKeysPanel key={`${prompt.accountId}:${prompt.need}`} prompt={prompt} /></div> : null}
    </MobileOverlayPanel>
  );
};
