import React from 'react';
import type { Fields } from './machine-model-fields';
import { Input } from '@/components/ui/input';
import { SettingsCheckboxRow, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { MODEL_CAPABILITIES } from './model-capabilities';

export function MachineModelFields({ value, onChange }: { value: Fields; onChange: (value: Fields) => void }) {
  const { t } = useI18n();
  return <div className="space-y-2">
    <SettingsCheckboxRow control="checkbox" label={t('settings.providers.page.custom.models.tools')} checked={value.tools ?? true} onChange={(tools) => onChange({ ...value, tools })} />
    <SettingsCheckboxRow control="checkbox" label={t('settings.providers.page.custom.models.imageGeneration')} checked={value.type === 'image'} onChange={(checked) => onChange({ ...value, type: checked ? 'image' : 'chat' })} />
    {(['input', 'output'] as const).map((field) => {
      const picked = value[field] ?? ['text'];
      return <SettingsStackedField key={field} label={t(field === 'input' ? 'settings.providers.page.custom.models.inputCapabilities' : 'settings.providers.page.custom.models.outputCapabilities')}>
        <div className="flex flex-wrap gap-2">{MODEL_CAPABILITIES.map((kind) => <label key={kind}>
          <input type="checkbox" checked={picked.includes(kind)} onChange={(event) => onChange({ ...value, [field]: event.target.checked ? [...picked, kind] : picked.filter((v) => v !== kind) })} /> {kind}
        </label>)}</div>
      </SettingsStackedField>;
    })}
    {([['inputPrice', 'inputPrice'], ['outputPrice', 'outputPrice'], ['cacheRead', 'cacheReadPrice'], ['cacheWrite', 'cacheWritePrice']] as const).map(([field, key]) =>
      <SettingsStackedField key={field} label={t(`settings.providers.page.custom.models.${key}`)}>
        <Input type="number" min={0} step="any" value={value[field] ?? ''} onChange={(event) => onChange({ ...value, [field]: event.target.value === '' ? null : event.target.valueAsNumber })} />
      </SettingsStackedField>)}
    <SettingsStackedField label={t('settings.providers.page.custom.models.variantsLabel')}>
      <Input defaultValue={value.variants?.join(', ')} onChange={(event) => onChange({ ...value, variants: event.target.value.split(',').map((part) => part.trim()).filter(Boolean) })} />
    </SettingsStackedField>
  </div>;
}
