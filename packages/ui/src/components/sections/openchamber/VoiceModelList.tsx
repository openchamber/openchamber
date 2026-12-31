import React from 'react';
import { Button } from '@/components/ui/button';
import { Radio } from '@/components/ui/radio';
import { Input } from '@/components/ui/input';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { SettingsCheckboxRow, SETTINGS_HELPER_CLASS, SettingsGroupTitle } from '@/components/sections/shared/SettingsSection';
import type { DictationModelState, useLocalSttModels } from '@/hooks/useLocalSttModels';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Model = DictationModelState & { accuracy?: number; speed?: number; size?: string; recommendation?: string | undefined; externallyManaged?: boolean };
type Actions = Pick<ReturnType<typeof useLocalSttModels>, 'request' | 'requestingId'> & {
    selected?: string;
    onSelect?: (id: string) => void;
};

function modelName(model: Model) {
    if (model.id === 'kokoro-en-v0_19') return 'Kokoro 0.19';
    if (model.id === 'kokoro-multi-lang-v1_1') return 'Kokoro 1.1';
    if (model.id === 'holos-uk-v1') return 'HolosTTS';
    return model.description ?? model.id;
}

function VoiceModelRow({ model, languages, request, requestingId, selected, onSelect }: Actions & { model: Model; languages: string[] }) {
    const { t, locale } = useI18n();
    const [expanded, setExpanded] = React.useState(false);
    const [confirm, setConfirm] = React.useState(false);
    const [accepted, setAccepted] = React.useState(false);
    const name = modelName(model);
    const size = model.size ?? (model.downloadBytes ? new Intl.NumberFormat(locale, {
        style: 'unit', unit: 'megabyte', maximumFractionDigits: 0,
    }).format(model.downloadBytes / 1e6) : null);
    const progress = model.downloading && model.downloadProgress != null ? `${model.downloadProgress}%` : null;
    const recommendation = model.recommendation ?? (model.id === 'kokoro-v1_0' || model.id === 'holos-uk-v1'
        ? t('settings.providers.connect.recommended') : null);
    const download = model.offline ? t('settings.skills.catalog.shared.actions.install') : t('settings.voice.page.stt.modelDownload');
    const remove = model.offline ? t('settings.sourceControl.actions.remove') : t('settings.voice.page.stt.modelDelete');
    const consent = model.id === 'supertonic-3' && confirm && !model.installed && !model.downloading;
    const summary = [recommendation, languages.length === 1 && onSelect ? null :
        languages.length <= 2 ? languages.join(', ') : !onSelect ? `${t('settings.voice.page.languages')} (${languages.length})` : null]
        .filter(Boolean).join(' · ');
    const shortName = name.replace(/\s*[(（][^()（）]+[)）]$/, '');
    const hasDetails = Boolean(model.accuracy || languages.length > 2);
    const Row = hasDetails ? 'button' : 'div';
    return (
        <div>
            <div className="flex items-center gap-2">
                {onSelect && <Radio disabled={model.offline && !model.installed} checked={selected === model.id} onChange={() => onSelect(model.id)} ariaLabel={name} />}
                <Row className="oc-control-focus flex rounded-md outline-none min-h-8 min-w-0 flex-1 items-center gap-2 text-start" title={name}
                    {...(hasDetails ? { type: 'button' as const, 'aria-expanded': expanded, 'aria-label': name, onClick: () => setExpanded(!expanded) } : {})}>
                    {!hasDetails ? <span className="size-3.5 shrink-0" />
                        : <Icon name="arrow-down-s" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none', !expanded && '-rotate-90 rtl:rotate-90')} />}
                    <span className="typography-ui-label truncate">
                        <span className="@xl:hidden">{shortName}</span>
                        <span className="hidden @xl:inline">{name}</span>
                    </span>
                    {summary && <span className="typography-meta truncate text-muted-foreground">
                        <span className="hidden @xl:inline">{summary}</span>
                        {!hasDetails && <span className="@xl:hidden">{languages.join(', ')}</span>}
                    </span>}
                    {progress ?? size ? <span className="typography-meta ms-auto shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">{progress ?? size}</span> : null}
                </Row>
                {model.externallyManaged ? null : model.downloading ? (
                    <span className="flex size-8 shrink-0 items-center justify-center" role="img" aria-label={`${download}: ${name}`}>
                        <Spinner className="size-4" />
                    </span>
                ) : (
                    <Button variant={model.installed ? 'destructive' : 'ghost'} size="icon"
                        disabled={(model.offline && !model.installed && !model.importable) || requestingId !== null || (consent && !accepted)}
                        title={model.installed ? remove : download} aria-label={`${model.installed ? remove : download}: ${name}`}
                        onClick={() => {
                            if (!model.installed && model.id === 'supertonic-3' && !confirm) {
                                setConfirm(true);
                                return;
                            }
                            void request(model.id, model.installed ? 'DELETE' : 'POST', consent && accepted);
                            setConfirm(false);
                            setAccepted(false);
                        }}>
                        <Icon name={model.installed ? 'delete-bin' : 'download'} className="h-4 w-4" />
                    </Button>
                )}
            </div>
            {expanded && hasDetails && <div className={`${SETTINGS_HELPER_CLASS} space-y-2 pb-3 pt-1 ${onSelect ? 'ps-11' : 'ps-[1.375rem]'}`}>
                {model.accuracy && <div>{t('settings.voice.page.stt.meta.accuracy')} {model.accuracy}/5 · {t('settings.voice.page.stt.meta.speed')} {model.speed}/5</div>}
                {languages.length > 0 && <p className={languages.length <= 2 ? '@xl:hidden' : undefined}>
                    <span className="text-foreground">{t('settings.voice.page.languages')}:</span> {languages.join(', ')}
                </p>}
            </div>}
            {model.downloadError && <p role="alert" className="typography-meta break-words text-[var(--status-error)]">{model.downloadError}</p>}
            {consent && <SettingsCheckboxRow control="checkbox" checked={accepted} onChange={setAccepted}
                label={t('settings.voice.page.localTts.acceptLicense')} ariaLabel={t('settings.voice.page.localTts.acceptLicense')}
                footer={<a className="text-[var(--primary-text)] hover:underline" target="_blank" rel="noopener noreferrer"
                    href="https://huggingface.co/supertone/supertonic-3/blob/3cadd1ee6394adea1bd021217a0e650ede09a323/LICENSE">OpenRAIL-M · Supertonic 3</a>} />}
        </div>
    );
}

export function VoiceModelList({ models, ...actions }: Actions & { models: Model[] }) {
    const { t, locale } = useI18n();
    const [filter, setFilter] = React.useState('');
    const input = React.useRef<HTMLInputElement>(null);
    const query = filter.trim().toLocaleLowerCase(locale);
    const display = new Intl.DisplayNames([locale], { type: 'language' });
    const rows = models.map(model => ({
        model, languages: (model.languages ?? []).filter(code => /^[a-z]{2,3}$/.test(code)).map(code => display.of(code) ?? code),
    })).filter(({ model, languages }) => !query || [model.id, modelName(model), model.description, ...languages, ...model.languages ?? [], ...model.speakers ?? []]
        .some(text => text?.toLocaleLowerCase(locale).includes(query)));
    return (
        <div className="space-y-3">
            <div className="relative">
                <Input ref={input} type="text" role="searchbox" spellCheck={false} className="pe-9"
                    value={filter} onChange={event => setFilter(event.target.value)}
                    onKeyDown={event => {
                        if (event.key === 'Escape' && filter) {
                            event.stopPropagation();
                            setFilter('');
                        }
                    }}
                    placeholder={t('settings.voice.page.localTts.filterPlaceholder')} aria-label={t('settings.voice.page.localTts.filterPlaceholder')} />
                {filter && <Button variant="ghost" size="icon" aria-label={t('settings.view.search.clear')}
                    className="absolute inset-y-0.5 inset-e-0.5 size-7"
                    onClick={() => { setFilter(''); input.current?.focus(); }}>
                    <Icon name="close" className="size-3.5" />
                </Button>}
            </div>
            {[true, false].map(installed => {
                const group = rows.filter(row => row.model.installed === installed);
                return group.length > 0 && <div key={String(installed)}>
                    <SettingsGroupTitle>{installed ? t('settings.voice.page.installed') : t('settings.voice.page.localTts.availableToDownload')}</SettingsGroupTitle>
                    {group.map(row => <VoiceModelRow key={row.model.id} {...row} {...actions} />)}
                </div>;
            })}
            {query && !rows.length && <p className={SETTINGS_HELPER_CLASS}>{t('settings.voice.page.localTts.filterNoMatch')}</p>}
        </div>
    );
}
