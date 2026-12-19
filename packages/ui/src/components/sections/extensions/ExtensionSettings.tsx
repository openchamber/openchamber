import React from 'react';
import { GUEST_SETTING_VALUE_MAX, type GuestSettingField, type GuestSettingsSection } from '@openchamber/sdk';
import {
  SETTINGS_CONTROL_CLUSTER_CLASS, SETTINGS_OPTION_STACK_CLASS, SETTINGS_SELECT_ROW_TRIGGER_CLASS,
  SettingsCheckboxRow, SettingsFieldRow, SettingsSection,
} from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGuestOauthStore } from '@/lib/guests/oauth-store';
import { useI18n } from '@/lib/i18n';
import { reportSettingsSaveState } from '@/lib/persistence';
import { getRuntimeKey } from '@/lib/runtime-switch';

type Props = { guestId: string; sections: GuestSettingsSection[]; disabled: boolean };

export const ExtensionSettings = ({ guestId, sections, disabled }: Props) => {
  const { t } = useI18n();
  const status = useGuestOauthStore((state) => state.byId[guestId]);
  const [load, setLoad] = React.useState<'loading' | 'ready' | 'failed'>('loading');
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [pending, setPending] = React.useState<Record<string, { value: string }>>({});
  const [owner] = React.useState(getRuntimeKey);
  React.useEffect(() => {
    let current = true;
    void useGuestOauthStore.getState().refresh(guestId).then((result) => {
      if (current) setLoad(result ? 'ready' : 'failed');
    });
    return () => { current = false; };
  }, [guestId]);

  const locked = disabled || load !== 'ready';
  const save = async (field: GuestSettingField, value: string) => {
    const secret = field.type === 'text' && field.secret === true;
    if (locked || owner !== getRuntimeKey() || (secret && !value)) return;
    const edit = { value };
    if (!secret) setPending((current) => ({ ...current, [field.id]: edit }));
    reportSettingsSaveState('saving');
    const saved = await useGuestOauthStore.getState().saveSetting(guestId, field.id, value, secret);
    if (!secret) setPending((current) => {
      if (current[field.id] !== edit) return current;
      const next = { ...current };
      delete next[field.id];
      return next;
    });
    if (owner === getRuntimeKey()) reportSettingsSaveState(saved ? 'saved' : 'error');
    else if (!saved) toast.error(t('settings.integrations.guests.toast.saveFailed', { name: field.label }));
  };

  const renderField = (field: GuestSettingField) => {
    const { id, label, description } = field;
    const value = pending[id]?.value ?? status?.settings[id];
    if (field.type === 'boolean') {
      return <SettingsCheckboxRow key={id} label={label} ariaLabel={label} info={description} disabled={locked}
        checked={value === 'true'} onChange={(next) => void save(field, String(next))} />;
    }
    if (field.type === 'select') {
      return (
        <SettingsFieldRow key={id} label={label} info={description}>
          <Select value={value ?? null} disabled={locked} onValueChange={(next) => { if (next) void save(field, next); }}>
            <SelectTrigger aria-label={label} className={SETTINGS_SELECT_ROW_TRIGGER_CLASS}>
              <SelectValue placeholder={t('settings.extensions.opencodePlugin.options.selectPlaceholder')}>
                {field.options.find((option) => option.value === value)?.label}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {field.options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsFieldRow>
      );
    }
    const stored = field.secret ? '' : value ?? '';
    return (
      <SettingsFieldRow key={id} label={label} info={description} controlClassName={SETTINGS_CONTROL_CLUSTER_CLASS}>
        <Input aria-label={label} type={field.secret ? 'password' : 'text'} autoComplete="off" disabled={locked}
          maxLength={GUEST_SETTING_VALUE_MAX} value={drafts[id] ?? stored}
          placeholder={field.secret && status?.secretsSet.includes(id) ? t('settings.integrations.guest.secret.saved') : undefined}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setDrafts((current) => ({ ...current, [id]: next }));
          }}
          onBlur={() => {
            const draft = drafts[id];
            if (draft === undefined) return;
            setDrafts((current) => {
              const next = { ...current };
              delete next[id];
              return next;
            });
            if (draft !== stored) void save(field, draft);
          }}
        />
      </SettingsFieldRow>
    );
  };

  return sections.map(({ title, fields }, index) => (
    <SettingsSection key={fields[0].id} title={title} contentClassName="space-y-3">
      {load === 'failed' && index === 0 ? <p role="alert" className="typography-meta text-destructive">{t('settings.extensions.settings.loadFailed')}</p> : null}
      {fields.some((field) => field.type !== 'boolean') ? <div>{fields.filter((field) => field.type !== 'boolean').map(renderField)}</div> : null}
      {fields.some((field) => field.type === 'boolean') ? (
        <div className={SETTINGS_OPTION_STACK_CLASS}>{fields.filter((field) => field.type === 'boolean').map(renderField)}</div>
      ) : null}
    </SettingsSection>
  ));
};
