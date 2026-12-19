import { useState } from 'react';
import { SettingsChipGroup, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import type { CustomProviderFormState } from './custom-provider-form';

type Discovery = NonNullable<CustomProviderFormState['discovery']>;

export function ProviderDiscoveryMode({ discovery, disabled, onChange }: {
  discovery: Discovery | null | undefined;
  disabled: boolean;
  onChange: (value: Discovery | null) => void;
}) {
  const { t } = useI18n();
  const [previous, setPrevious] = useState<Discovery>({ format: 'openai' });
  const mode = t('settings.providers.page.custom.discovery.mode');
  const format = t('settings.providers.page.custom.discovery.format');
  return <>
    <SettingsStackedField label={mode} info={t('settings.providers.page.custom.discovery.autoInfo')}>
      <SettingsChipGroup aria-label={mode} value={discovery ? 'automatic' : 'manual'}
        options={[
          { value: 'automatic', label: t('settings.providers.page.custom.discovery.automatic'), disabled },
          { value: 'manual', label: t('settings.providers.page.custom.discovery.manual'), disabled },
        ]}
        onChange={(value) => {
          if (value === 'manual' && discovery) {
            setPrevious(discovery);
            onChange(null);
          } else if (value === 'automatic' && !discovery) {
            onChange(previous);
          }
        }}
      />
    </SettingsStackedField>
    {discovery && <SettingsStackedField label={format}>
      <SettingsChipGroup<Discovery['format']> aria-label={format} value={discovery.format}
        options={[
          { value: 'openai', label: 'OpenAI', disabled },
          { value: 'openrouter', label: 'OpenRouter', disabled },
          { value: 'litellm', label: 'LiteLLM', disabled },
        ]}
        onChange={(value) => onChange({ ...discovery, format: value })}
      />
    </SettingsStackedField>}
  </>;
}
