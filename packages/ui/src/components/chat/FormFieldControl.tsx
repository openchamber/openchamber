import React from 'react';
import type { FormField } from '@/lib/opencode/model';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { dominantTextDirection } from '@/lib/i18n/textDirection';
import { FormAnswerBox } from './FormAnswerBox';
import type { FormDraftTarget } from './formDrafts';
import { FormMarkdown } from './FormMarkdown';
import { isRecommendedOption, stripRecommendedMarker } from './formSerializers';
import { type FormValues, isAnswerableField, toFiniteNumber, valueOf } from './formCardState';

export interface FormFieldControlProps {
    field: FormField;
    values: FormValues;
    missing: string[];
    showErrors: boolean;
    isResponding: boolean;
    draft?: FormDraftTarget | null;
    updateValue: (key: string, patch: Partial<FormValues[string]>) => void;
    onTextKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}

export function FormFieldControl({ field, values, missing, showErrors, isResponding, draft, updateValue, onTextKeyDown }: FormFieldControlProps) {
const { t } = useI18n();
const value = valueOf(values, field.key);
const isMissing = showErrors && missing.includes(field.key);
const label = field.title?.trim() || field.key;
const dir = dominantTextDirection(
    label,
    field.description,
    ...('options' in field ? field.options ?? [] : []).flatMap((option) => [option.label, option.description]),
);

return (
        <div key={field.key} dir={dir} className="px-1.5 py-1">
            <div className="flex items-baseline gap-1.5">
                <span className={cn('typography-meta font-medium', isMissing ? 'text-[var(--status-error)]' : 'text-foreground')}>
                    {label}
                </span>
                {isAnswerableField(field) && field.required ? (
                    <span className="typography-micro text-muted-foreground">{t('chat.formCard.required')}</span>
                ) : null}
            </div>
            {field.description ? (
                <FormMarkdown content={field.description} size="micro" className="text-muted-foreground mb-1" />
            ) : null}

            {field.type === 'external' ? (
                <a
                    href={field.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 typography-meta text-primary hover:underline"
                >
                    <Icon name="external-link" className="h-3 w-3" />
                    {t('chat.formCard.openLink')}
                </a>
            ) : null}

            {field.type === 'boolean' ? (
                <label className="flex w-fit items-center gap-2 px-1 py-1 text-muted-foreground transition-colors hover:text-foreground">
                    <Checkbox
                        checked={value.boolean}
                        onChange={() => updateValue(field.key, { boolean: !value.boolean })}
                        disabled={isResponding}
                    />
                    <span className="typography-meta">{t('chat.formCard.yes')}</span>
                </label>
            ) : null}

            {field.type === 'number' || field.type === 'integer' ? (
                <Input
                    type="number"
                    inputSize="compact"
                    inputMode={field.type === 'integer' ? 'numeric' : 'decimal'}
                    step={field.type === 'integer' ? 1 : 'any'}
                    min={toFiniteNumber(field.minimum) ?? undefined}
                    max={toFiniteNumber(field.maximum) ?? undefined}
                    value={value.number ?? ''}
                    disabled={isResponding}
                    onChange={(event) => {
                        const parsed = event.target.value === '' ? null : Number(event.target.value);
                        updateValue(field.key, { number: parsed !== null && Number.isFinite(parsed) ? parsed : null });
                    }}
                />
            ) : null}

            {(field.type === 'string' || field.type === 'multiselect') && (field.options?.length ?? 0) > 0 ? (
                <div className="space-y-0.5">
                    {(field.options ?? []).map((option) => {
                        const multiple = field.type === 'multiselect';
                        const selected = !value.custom || multiple ? value.selected.includes(option.value) : false;
                        const toggle = () => {
                            if (multiple) {
                                const next = value.selected.includes(option.value)
                                    ? value.selected.filter((entry) => entry !== option.value)
                                    : [...value.selected, option.value];
                                updateValue(field.key, { selected: next });
                                return;
                            }
                            updateValue(field.key, selected ? { selected: [] } : { selected: [option.value], custom: false });
                        };
                        return (
                            <button
                                key={option.value}
                                type="button"
                                aria-pressed={selected}
                                onClick={toggle}
                                disabled={isResponding}
                                className={cn(
                                    'w-full px-1.5 py-1 text-start rounded transition-colors hover:bg-interactive-hover/30',
                                    selected ? 'bg-interactive-selection/20' : null,
                                    isResponding ? 'opacity-60 cursor-not-allowed' : null,
                                )}
                            >
                                <div className="flex items-center gap-2">
                                    <span aria-hidden className={cn(
                                        'oc-control-choice oc-control-ink flex size-3.5 shrink-0 items-center justify-center',
                                        multiple ? 'rounded-[calc(4px*var(--oc-corners,1))]' : 'rounded-full',
                                        selected ? 'bg-[var(--oc-control-solid)] text-[var(--oc-control-ink)]' : 'border border-foreground/40',
                                    )}>
                                        {selected && (multiple
                                            ? <Icon name="check" className="size-3" />
                                            : <span className="size-1.5 rounded-full bg-[var(--oc-control-ink)]" />)}
                                    </span>
                                    <span
                                        className={cn(
                                            'typography-meta min-w-0 [overflow-wrap:anywhere]',
                                            selected ? 'text-foreground' : 'text-foreground/80',
                                        )}
                                    >
                                        {stripRecommendedMarker(option.label)}
                                    </span>
                                    {isRecommendedOption(option.label) ? (
                                        <span className="typography-micro shrink-0 text-primary/80">
                                            {t('chat.questionCard.recommended')}
                                        </span>
                                    ) : null}
                                </div>
                                {option.description ? (
                                    <div className="typography-micro break-words ps-[22px] text-muted-foreground">
                                        {option.description}
                                    </div>
                                ) : null}
                            </button>
                        );
                    })}

                    {field.custom ? (
                        <>
                            <button
                                type="button"
                                onClick={() => updateValue(field.key, { custom: true, selected: field.type === 'multiselect' ? value.selected : [] })}
                                disabled={isResponding}
                                className={cn(
                                    'w-full px-1.5 py-1 text-start rounded transition-colors hover:bg-interactive-hover/30',
                                    value.custom ? 'bg-interactive-selection/20' : null,
                                )}
                            >
                                <div className="flex items-center gap-2">
                                    <Icon
                                        name="edit"
                                        className={cn('h-3.5 w-3.5', value.custom ? 'text-foreground' : 'text-muted-foreground')}
                                    />
                                    <span
                                        className={cn(
                                            'typography-meta',
                                            value.custom ? 'text-foreground' : 'text-muted-foreground',
                                        )}
                                    >
                                        {t('chat.formCard.other')}
                                    </span>
                                </div>
                            </button>
                            {value.custom ? (
                                <div className="ps-6 pe-1 pt-0.5">
                                    <FormAnswerBox
                                        fieldKey={field.key}
                                        draft={draft}
                                        files={value.files}
                                        value={value.text}
                                        placeholder={t('chat.formCard.yourAnswer')}
                                        disabled={isResponding}
                                        autoFocus
                                        onValueChange={(next) => updateValue(field.key, { text: next })}
                                        onKeyDown={onTextKeyDown}
                                    />
                                </div>
                            ) : null}
                        </>
                    ) : null}
                </div>
            ) : null}

            {field.type === 'string' && (field.options?.length ?? 0) === 0 ? (
                <FormAnswerBox
                    fieldKey={field.key}
                    draft={draft}
                    files={value.files}
                    value={value.text}
                    placeholder={field.placeholder ?? t('chat.formCard.yourAnswer')}
                    disabled={isResponding}
                    onValueChange={(next) => updateValue(field.key, { text: next })}
                    onKeyDown={onTextKeyDown}
                />
            ) : null}
        </div>
    );
}
