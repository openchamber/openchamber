import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Checkbox } from '@/components/ui/checkbox';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { useI18n } from '@/lib/i18n';

export function VoiceToggle({ checked, onChange, label, info, settingsItem }: {
    checked: boolean;
    onChange: (value: boolean) => void;
    label: string;
    info?: string;
    settingsItem?: string;
}) {
    return (
        <div className="flex min-h-7 items-center gap-2" data-settings-item={settingsItem}>
            <Checkbox ariaLabel={label} checked={checked} onChange={onChange} />
            <button type="button" tabIndex={-1} className="typography-meta text-start" onClick={() => onChange(!checked)}>{label}</button>
            {info && <SettingsInfoHint>{info}</SettingsInfoHint>}
        </div>
    );
}

export function VoiceCard({ icon, title, provider, action, open, children, settingsItem }: React.PropsWithChildren<{
    icon: 'mic' | 'volume-up';
    title: string;
    provider: string;
    action?: React.ReactNode;
    open: () => void;
    settingsItem: string;
}>) {
    const { t } = useI18n();
    return (
        <section className="oc-tile flex min-w-0 flex-col rounded-xl" data-settings-item={settingsItem}>
            <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex min-h-5 items-center gap-2">
                    <Icon name={icon} className="size-4 shrink-0 text-[var(--primary-text)]" />
                    <h2 className="typography-settings-group-title min-w-0 flex-1">{title}</h2>
                    {action}
                </div>
                {children}
            </div>
            <button type="button" onClick={open} aria-label={`${title}: ${t('settings.voice.page.manage')}`}
                className="oc-tile-hover flex min-h-9 items-center gap-1.5 rounded-b-xl border-t border-edge px-4 py-2 text-start">
                <Icon name="settings-3" className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="typography-meta min-w-0 flex-1">{t('settings.voice.page.manage')}</span>
                <span className="typography-meta text-muted-foreground">{provider}</span>
                <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground rtl:rotate-180" />
            </button>
        </section>
    );
}

export function SpeechControl({ label, value, setValue, volume = false, suffix = '' }: {
    label: string;
    value: number;
    setValue: (value: number) => void;
    volume?: boolean;
    suffix?: string;
}) {
    const min = volume ? 0 : 0.5;
    const max = volume ? 1 : 2;
    const text = volume ? `${Math.round(value * 100)}%` : `${value.toFixed(1)}${suffix}`;
    return (
        <label className="typography-meta col-span-full grid min-h-7 grid-cols-subgrid items-center gap-x-3">
            <span>{label}</span>
            <input type="range" min={min} max={max} step={0.1} value={value} aria-valuetext={text} aria-label={label}
                onChange={event => setValue(Number(event.target.value))}
                className="h-7 w-full min-w-0 cursor-pointer appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[var(--interactive-border)] [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-[var(--interactive-border)] [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary" />
            <span className="typography-meta text-end tabular-nums text-muted-foreground">{text}</span>
        </label>
    );
}
