import React from 'react';

import { SETTINGS_HELPER_CLASS, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { VoiceApiKeyField } from './VoiceApiKeyField';

export const OpenAIPlaybackFields = ({ isAvailable, hasKey }: { isAvailable: boolean; hasKey: boolean }) => {
    const { t } = useI18n();
    return (
        <>
            <p className={SETTINGS_HELPER_CLASS}>{t('settings.voice.page.openaiShutdown')}</p>
            <SettingsStackedField
                label={(
                    <span className={cn(!isAvailable && 'text-[var(--status-error)]')}>
                        {t('settings.voice.page.field.apiKey')}
                    </span>
                )}
                description={isAvailable && !hasKey
                    ? t('settings.voice.page.field.apiKeyHintUsingConfig')
                    : !isAvailable
                        ? t('settings.voice.page.field.apiKeyHintRequired')
                        : t('settings.voice.page.field.apiKeyHintProvide')}
            >
                <VoiceApiKeyField kind="openai" />
            </SettingsStackedField>
        </>
    );
};
