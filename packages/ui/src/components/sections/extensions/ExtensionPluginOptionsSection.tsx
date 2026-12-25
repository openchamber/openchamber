import React from 'react';
import type { JsonValue, OpenCodePluginOptionField } from '@openchamber/sdk';

import {
  SETTINGS_CONTROL_CLUSTER_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_NUMBER_INPUT_CLASS,
  SETTINGS_OPTION_STACK_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsSection,
} from '@/components/sections/shared/SettingsSection';
import { BusyButton } from '@/components/sections/BusyButton';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGuestOpenCodePluginOptions } from '@/hooks/useGuestOpenCodePluginOptions';
import type { InstalledGuest, OpenCodePluginDeliveryState } from '@/lib/guests/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type ExtensionPluginOptionsSectionProps = {
  guest: InstalledGuest;
  disabled: boolean;
  pluginDelivery: OpenCodePluginDeliveryState | null;
};

const isStringValue = (value: JsonValue | undefined): value is string => (
  value !== null && value !== undefined && Object(value) !== value && String(value) === value
);

const isFiniteNumber = (value: JsonValue | undefined): value is number => Number.isFinite(value);

const isBooleanValue = (value: JsonValue | undefined): value is boolean => value === true || value === false;

const isExternalDelivery = (delivery: OpenCodePluginDeliveryState | null): boolean => delivery === 'none' || delivery === 'remote';

const readStringOption = (value: JsonValue | undefined, fallback: string | number | boolean | undefined): string => {
  if (isStringValue(value)) return value;
  return isStringValue(fallback) ? fallback : '';
};

const readNumberOption = (value: JsonValue | undefined, fallback: string | number | boolean | undefined): number | undefined => {
  if (isFiniteNumber(value)) return value;
  return isFiniteNumber(fallback) ? fallback : undefined;
};

const readBooleanOption = (value: JsonValue | undefined, fallback: string | number | boolean | undefined): boolean => {
  if (isBooleanValue(value)) return value;
  return isBooleanValue(fallback) ? fallback : false;
};

export const ExtensionPluginOptionsSection: React.FC<ExtensionPluginOptionsSectionProps> = ({
  guest,
  disabled,
  pluginDelivery,
}) => {
  const { t } = useI18n();
  const fields = guest.opencodePlugin ? guest.opencodePluginOptions ?? [] : [];
  const enabled = fields.length > 0 && !isExternalDelivery(pluginDelivery);
  const { status, options, secretsSet, unreadableSecrets, secretStorage, delivery, saveUpdate } = useGuestOpenCodePluginOptions(guest.id, enabled);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const effectiveDelivery = delivery ?? pluginDelivery;

  if (!enabled || isExternalDelivery(effectiveDelivery)) {
    return null;
  }

  const valueFields = fields.filter((field) => field.type !== 'boolean');
  const booleanFields = fields.filter((field) => field.type === 'boolean');
  const secretsSetLookup = new Set(secretsSet);
  const controlsDisabled = disabled || status !== 'ready';
  const storage = secretStorage ?? 'unknown';
  const storageReady = storage === 'system' || storage === 'mounted';

  const setDraft = (fieldId: string, value: string) => {
    setDrafts((previous) => ({ ...previous, [fieldId]: value }));
  };

  const clearDraft = (fieldId: string) => {
    setDrafts((previous) => {
      if (!(fieldId in previous)) return previous;
      const next = { ...previous };
      delete next[fieldId];
      return next;
    });
  };

  const commitTextField = (field: OpenCodePluginOptionField) => {
    if (!Object.hasOwn(drafts, field.id)) return;
    const draft = drafts[field.id] ?? '';
    clearDraft(field.id);
    if (field.secret === true) {
      if (draft.length === 0) return;
      void saveUpdate({ options: { [field.id]: draft } });
      return;
    }
    const current = readStringOption(options[field.id], field.default);
    if (draft === current) return;
    void saveUpdate({ options: { [field.id]: draft } });
  };

  const renderValueField = (field: OpenCodePluginOptionField) => {
    if (field.type === 'number') {
      const current = readNumberOption(options[field.id], field.default);
      return (
        <SettingsFieldRow
          key={field.id}
          label={field.label}
          info={field.description}
        >
          <NumberInput
            value={current}
            fallbackValue={isFiniteNumber(field.default) ? field.default : undefined}
            min={field.min}
            max={field.max}
            step={field.step}
            placeholder={field.placeholder}
            aria-label={field.label}
            disabled={controlsDisabled}
            deferExternalValueWhileFocused
            containerClassName={SETTINGS_NUMBER_INPUT_CLASS}
            onValueChange={(next) => {
              if (next === current) return;
              void saveUpdate({ options: { [field.id]: next } });
            }}
          />
        </SettingsFieldRow>
      );
    }

    if (field.type === 'select') {
      const choices = field.choices ?? [];
      const current = readStringOption(options[field.id], field.default);
      const labelByValue = new Map(choices.map((choice) => [choice.value, choice.label]));
      return (
        <SettingsFieldRow
          key={field.id}
          label={field.label}
          info={field.description}
        >
          <Select
            value={current || undefined}
            disabled={controlsDisabled}
            onValueChange={(next) => {
              if (next === current) return;
              void saveUpdate({ options: { [field.id]: next } });
            }}
          >
            <SelectTrigger className={SETTINGS_SELECT_ROW_TRIGGER_CLASS} aria-label={field.label}>
              <SelectValue placeholder={t('settings.extensions.opencodePlugin.options.selectPlaceholder')}>
                {(value) => {
                  const selected = value !== null && value !== undefined && Object(value) !== value && String(value) === value ? value : '';
                  if (selected.length === 0) {
                    return t('settings.extensions.opencodePlugin.options.selectPlaceholder');
                  }
                  return labelByValue.get(selected) ?? selected;
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {choices.map((choice) => (
                <SelectItem key={choice.value} value={choice.value}>
                  {choice.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsFieldRow>
      );
    }

    if (field.secret === true) {
      const unreadable = unreadableSecrets.includes(field.id);
      const hasSecret = secretsSetLookup.has(field.id);
      const value = Object.hasOwn(drafts, field.id) ? drafts[field.id] : '';
      return (
        <SettingsFieldRow
          key={field.id}
          label={field.label}
          info={field.description}
          description={unreadable ? t('settings.extensions.opencodePlugin.options.unreadable') : undefined}
          alignEnd={false}
          controlClassName={cn(SETTINGS_CONTROL_CLUSTER_CLASS, '@xl:w-full @xl:flex-1')}
        >
          <Input
            type="password"
            autoComplete="off"
            value={value}
            placeholder={
              hasSecret && storageReady
                ? t('settings.extensions.opencodePlugin.options.secretSetPlaceholder')
                : storageReady ? field.placeholder ?? t('settings.extensions.opencodePlugin.options.secretPlaceholder') : ''
            }
            aria-label={field.label}
            disabled={controlsDisabled || !storageReady}
            className="min-w-0 flex-1"
            onChange={(event) => setDraft(field.id, event.target.value)}
            onBlur={() => commitTextField(field)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitTextField(field);
              }
            }}
          />
          {(hasSecret || unreadable) && value.length === 0 ? (
            <BusyButton
              type="button"
              size="sm"
              variant="ghost"
              busy={status !== 'ready'}
              disabled={disabled}
              aria-label={t('settings.extensions.opencodePlugin.options.secretClear.aria', { label: field.label })}
              onClick={() => saveUpdate({ unset: [field.id] })}
            >
              {t('settings.extensions.opencodePlugin.options.secretClear')}
            </BusyButton>
          ) : null}
        </SettingsFieldRow>
      );
    }

    const current = readStringOption(options[field.id], field.default);
    const value = Object.hasOwn(drafts, field.id) ? drafts[field.id] : current;
    return (
      <SettingsFieldRow
        key={field.id}
        label={field.label}
        info={field.description}
        alignEnd={false}
        controlClassName={cn(SETTINGS_CONTROL_CLUSTER_CLASS, '@xl:w-full @xl:flex-1')}
      >
        <Input
          type="text"
          value={value}
          placeholder={field.placeholder}
          aria-label={field.label}
          disabled={controlsDisabled}
          className="min-w-0 flex-1"
          onChange={(event) => setDraft(field.id, event.target.value)}
          onBlur={() => commitTextField(field)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitTextField(field);
            }
          }}
        />
      </SettingsFieldRow>
    );
  };

  return (
    <SettingsSection
      title={t('settings.extensions.opencodePlugin.options.title')}
      description={status === 'ready' && fields.some((field) => field.secret)
        ? storage === 'starting' ? t('common.loading') : t(`settings.extensions.opencodePlugin.options.storage.${storage}`)
        : undefined}
      contentClassName="space-y-4"
    >
      {status === 'error' ? (
        <p className="typography-meta text-[var(--status-error)]">
          {t('settings.extensions.opencodePlugin.options.loadFailed')}
        </p>
      ) : null}
      {valueFields.length > 0 ? (
        <div>
          {valueFields.map(renderValueField)}
        </div>
      ) : null}
      {booleanFields.length > 0 ? (
        <div className={SETTINGS_OPTION_STACK_CLASS}>
          {booleanFields.map((field) => {
            const checked = readBooleanOption(options[field.id], field.default);
            return (
              <SettingsCheckboxRow
                key={field.id}
                checked={checked}
                disabled={controlsDisabled}
                label={field.label}
                info={field.description}
                ariaLabel={field.label}
                onChange={(next) => {
                  if (next === checked) return;
                  void saveUpdate({ options: { [field.id]: next } });
                }}
              />
            );
          })}
        </div>
      ) : null}
      {effectiveDelivery === 'restart' ? (
        <p className={SETTINGS_HELPER_CLASS}>
          {t('settings.extensions.opencodePlugin.options.deliveryRestart')}
        </p>
      ) : null}
    </SettingsSection>
  );
};
