import React, { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from "@/components/icon/Icon";
import { SETTINGS_CONTROL_CLUSTER_CLASS } from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';
import type { VoiceApiKeyKind } from '@/lib/voiceKeysApi';

export const VoiceApiKeyField: React.FC<{ kind: VoiceApiKeyKind; speechServer?: string | null; onSaved?: () => void }> = ({ kind, speechServer, onSaved }) => {
    const { t } = useI18n();
    const saved = useConfigStore((state) => state.voiceApiKeys[kind]);
    const setVoiceApiKey = useConfigStore((state) => state.setVoiceApiKey);
    const [draft, setDraft] = useState('');
    const [isSaving, setIsSaving] = useState(false);

    const save = useCallback(async (value: string | null) => {
        setIsSaving(true);
        const ok = await setVoiceApiKey(kind, value, speechServer);
        setIsSaving(false);
        if (ok) {
            setDraft('');
            onSaved?.();
        } else {
            toast.error(t('settings.voice.page.toast.apiKeySaveFailed'));
        }
    }, [kind, onSaved, setVoiceApiKey, speechServer, t]);

    const commitDraft = useCallback(() => {
        const value = draft.trim();
        if (value) void save(value);
    }, [draft, save]);

    return (
        <div className={cn('relative', SETTINGS_CONTROL_CLUSTER_CLASS)}>
            <Input
                type="password"
                value={draft}
                disabled={isSaving}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitDraft}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' && draft.trim()) e.currentTarget.blur();
                }}
                placeholder={saved ? t('settings.voice.page.field.apiKeySavedPlaceholder') : 'sk-...'}
                aria-label={t('settings.voice.page.field.apiKey')}
                className="pe-9"
            />
            {saved && !draft && (
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => void save(null)}
                    disabled={isSaving}
                    aria-label={t('settings.voice.page.field.apiKeyRemove')}
                    className="absolute inset-y-0.5 inset-e-0.5 size-7"
                >
                    <Icon name="close" className="size-3.5" />
                </Button>
            )}
        </div>
    );
};
