import { formatMessage, useI18nStore } from '@/lib/i18n';

export const openCodeVoiceFailure = (reasonCode: string | undefined, model: string | undefined, serverMessage: string) => (
    reasonCode === 'provider_response_unreadable' && model
        ? formatMessage(useI18nStore.getState().dictionary, 'settings.voice.opencode.unreadableResponse', { model })
        : serverMessage
);
