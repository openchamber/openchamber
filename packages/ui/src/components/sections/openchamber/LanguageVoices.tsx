import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { SettingsFieldRow, SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { saveLanguageVoice, useLanguageVoices } from '@/lib/voice/languageVoices';
import { LongVoicePicker } from './LongVoicePicker';
import { previews, type VoiceOption, type LocalSpeechModel } from './installedVoiceOptions';

type Props = {
    provider: 'local' | 'say';
    models: LocalSpeechModel[];
    voices: VoiceOption[];
    sayVoices: { name: string; locale: string }[];
    previewLocal: (voice: VoiceOption, language: string) => void;
    previewSay: (voice: string, language: string) => void;
    playing: string | null;
};

export function LanguageVoices({ provider, models, voices, sayVoices, previewLocal, previewSay, playing }: Props) {
    const { t, locale } = useI18n();
    const [adding, setAdding] = React.useState<string | null>(null);
    const saved = useLanguageVoices(state => state[provider]);
    const display = new Intl.DisplayNames([locale], { type: 'language' });
    const name = (code: string) => display.of(code) ?? code;
    const supported = new Map(models.map(model => [model.id, model.languages]));
    const choices = (code: string) => provider === 'local'
        ? voices.filter(v => v.language ? v.language === code : supported.get(v.modelId)?.includes(code))
        : sayVoices.filter(v => v.locale.toLowerCase().split(/[-_]/)[0] === code).map(v => v.name);
    const codes = [...previews.keys()].filter(code => choices(code).length > 0 && !saved.some(entry => entry.language === code))
        .sort((a, b) => name(a).localeCompare(name(b), locale));
    const rows = saved.map(entry => entry.language);
    if (adding && codes.includes(adding)) rows.push(adding);
    const label = (voice: string | VoiceOption) => typeof voice === 'string' ? voice : voice.label;
    return <>
        {rows.sort((a, b) => name(a).localeCompare(name(b), locale)).map(code => {
            const pref = saved.find(entry => entry.language === code);
            const options = choices(code);
            const current = options.find(option => pref && (typeof option === 'string'
                ? 'voice' in pref && pref.voice === option
                : 'model' in pref && pref.model === option.modelId && pref.speakerId === option.speakerId));
            return (
                <SettingsFieldRow key={code} label={name(code)}>
                    {options.length ? <LongVoicePicker voices={options.map(label)} ariaLabel={name(code)}
                        value={current ? label(current) : t('settings.voice.page.field.selectVoicePlaceholder')}
                        triggerLabel={current ? label(current).split(' · ').slice(0, 2).join(' · ') : undefined}
                        onPick={value => {
                            const voice = options.find(item => label(item) === value);
                            if (voice) saveLanguageVoice(provider, code, voice);
                            setAdding(null);
                        }} /> : <span className={SETTINGS_HELPER_CLASS}>{t('settings.voice.page.stt.modelNotInstalled')}</span>}
                    {current && <Button variant="ghost" size="sm" className={SETTINGS_ICON_BUTTON_CLASS}
                        aria-label={`${t('settings.voice.page.actions.preview')}: ${name(code)}`}
                        onClick={() => typeof current === 'string' ? previewSay(current, code) : previewLocal(current, code)}>
                        <Icon name={playing === code ? 'stop' : 'play'} className="size-4" />
                    </Button>}
                    <Button variant="ghost" size="sm" className={SETTINGS_ICON_BUTTON_CLASS}
                        aria-label={`${t('settings.sourceControl.actions.remove')}: ${name(code)}`}
                        onClick={() => { saveLanguageVoice(provider, code); setAdding(null); }}>
                        <Icon name="close" className="size-4" />
                    </Button>
                </SettingsFieldRow>
            );
        })}
        {rows.length > 0 && <SettingsFieldRow label={t('settings.voice.page.otherLanguages')}>
            <span className={SETTINGS_HELPER_CLASS}>{t('settings.providers.page.custom.discovery.automatic')}</span>
        </SettingsFieldRow>}
        {codes.length > 0 && (!adding || !codes.includes(adding)) && <LongVoicePicker languagePicker voices={codes.map(name)} value={t('settings.voice.page.addLanguage')}
            ariaLabel={t('settings.voice.page.addLanguage')} onPick={value => setAdding(codes.find(code => name(code) === value) ?? null)} />}
    </>;
}
