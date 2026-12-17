import type { I18nKey } from '@/lib/i18n';
import type { VoiceProvider } from '@/stores/config/types';

export const VOICE_PROVIDER_LABEL_KEYS = {
    browser: 'settings.voice.page.provider.browser',
    local: 'settings.voice.page.provider.local',
    openai: 'settings.voice.page.provider.openai',
    'openai-compatible': 'settings.voice.page.provider.custom',
    opencode: 'settings.voice.page.provider.opencode',
    say: 'settings.voice.page.provider.say',
} satisfies Record<VoiceProvider, I18nKey>;
