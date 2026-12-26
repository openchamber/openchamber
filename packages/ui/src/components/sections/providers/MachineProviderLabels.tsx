import React from 'react';
import { z } from 'zod';
import { SettingsSection, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { Input } from '@/components/ui/input';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { generateUuid } from '@/lib/uuid';
import { MachineModelFields } from './MachineModelFields';
import { MachineProviderEndpoint } from './MachineProviderEndpoint';
import { changedModelFields, modelFields } from './machine-model-fields';

const labels = z.object({
  name: z.string(), models: z.array(z.object({ id: z.string(), name: z.string(), removable: z.boolean().optional(), enabled: z.boolean().default(true) })),
  limits: z.record(z.string(), z.object({ context: z.number().optional(), output: z.number().optional() })).optional(),
  metadata: z.record(z.string(), modelFields).optional(),
  path: z.string().optional(), writable: z.boolean().optional(), supportsHeader: z.boolean().optional(), supportsEndpoint: z.boolean().optional(), version: z.string(),
});
export function MachineProviderLabels({ directory, providerId, onSaved, onCancel }: {
  directory: string; providerId: string; onSaved: () => void; onCancel: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = React.useState<z.infer<typeof labels> | null>(null);
  const initial = React.useRef<z.infer<typeof labels> | null>(null);
  const [added, setAdded] = React.useState<{ row: string; id: string; name: string }[]>([]);
  const [removed, setRemoved] = React.useState<ReadonlySet<string>>(new Set());
  const [headerName, setHeaderName] = React.useState('');
  const [headerValue, setHeaderValue] = React.useState('');
  const enabledCount = (draft?.models.filter((model) => model.enabled && !removed.has(model.id)).length ?? 0) + added.length;
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const lifetime = React.useRef<AbortController | null>(null);
  const mount = React.useCallback(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void runtimeFetch(`/api/provider/${encodeURIComponent(providerId)}/labels/machine`, { directory, signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const value = labels.parse(await response.json());
        if (!controller.signal.aborted) {
          initial.current = value;
          setDraft(value);
        }
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [directory, providerId]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const signal = lifetime.current?.signal;
    const original = initial.current;
    if (!draft || !original || busy || !signal || signal.aborted) return;
    setBusy(true);
    setFailed(false);
    try {
      const originalNames = new Map(original.models.map(({ id, name }) => [id, name]));
      const result = await runtimeFetch(headerName ? '/api/provider/edit-connection/machine' : '/api/provider/edit/machine', {
        directory, signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          providerID: providerId, version: original.version, name: draft.name === original.name ? undefined : draft.name,
          models: draft.models.filter(({ id, name }) => !removed.has(id) && name !== originalNames.get(id)).map(({ id, name }) => ({ id, name })),
          add: added.map(({ id, name }) => ({ id, name })), remove: [...removed],
          header: headerName ? { name: headerName, value: headerValue } : undefined,
          metadata: draft.metadata && Object.entries(draft.metadata).flatMap(([id, row]) => {
            if (removed.has(id)) return [];
            const before = original.metadata?.[id];
            const fields = changedModelFields(row, before);
            return Object.keys(fields).length ? [{ id, fields }] : [];
          }),
          limits: draft.limits && Object.entries(draft.limits).flatMap(([id, value]) => {
            if (removed.has(id)) return [];
            const before = original.limits?.[id];
            if (value.context === before?.context && value.output === before?.output) return [];
            return [{ id, context: value.context === before?.context ? undefined : value.context ?? null,
              output: value.output === before?.output ? undefined : value.output ?? null }];
          }),
        }),
      });
      if (!result.ok) throw new Error();
      if (!signal.aborted) onSaved();
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  return <SettingsSection title={t('settings.providers.page.custom.editTitle')}>
    {draft?.supportsEndpoint && <MachineProviderEndpoint directory={directory} providerId={providerId} version={draft.version} onSaved={onSaved} />}
    <form ref={mount} onSubmit={save} className="space-y-3">
      {draft && <>
        {draft.path && <p className="break-all typography-meta text-muted-foreground">{t('settings.providers.page.configuredIn', { sources: draft.path })}</p>}
        <SettingsStackedField label={t('settings.providers.page.custom.field.name.label')}>
          <Input required disabled={busy} aria-label={t('settings.providers.page.custom.field.name.label')} value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </SettingsStackedField>
        {draft.supportsHeader && <>
          <SettingsStackedField label={t('settings.providers.page.custom.headers.keyLabel')}>
            <Input value={headerName} required={Boolean(headerValue)} disabled={busy} onChange={(event) => setHeaderName(event.target.value)} />
          </SettingsStackedField>
          <SettingsStackedField label={t('settings.providers.page.custom.headers.valueLabel')}>
            <Input type="password" autoComplete="new-password" value={headerValue} required={Boolean(headerName)} disabled={busy} onChange={(event) => setHeaderValue(event.target.value)} />
          </SettingsStackedField>
        </>}
        {draft.models.map(({ id, name, removable }) => <SettingsStackedField key={id} label={id}>
          <Input required disabled={busy || removed.has(id)} aria-label={id} value={name} onChange={(event) => {
            setDraft({ ...draft, models: draft.models.map((row) => row.id === id ? { ...row, name: event.target.value } : row) });
          }} />
          {draft.limits && (['context', 'output'] as const).map((field) => {
            const text = t(field === 'context' ? 'settings.providers.page.custom.models.contextWindow' : 'settings.providers.page.custom.models.maxOutputTokens');
            const saved = draft.limits?.[id];
            return <SettingsStackedField key={field} label={text}><Input aria-label={`${id}: ${text}`} type="number" min={1} step={1}
              disabled={busy || removed.has(id) || draft.writable === false} value={saved?.[field] ?? ''} onChange={(event) => {
                setDraft({ ...draft, limits: { ...draft.limits, [id]: { ...saved, [field]: event.target.value === '' ? undefined : event.target.valueAsNumber } } });
              }} /></SettingsStackedField>;
          })}
          {removable && <Button type="button" size="sm" variant="ghost" disabled={busy || (!removed.has(id) && enabledCount <= 1)}
            onClick={() => setRemoved((previous) => {
              const next = new Set(previous);
              if (next.has(id)) next.delete(id); else next.add(id);
              return next;
            })}>{t(removed.has(id) ? 'projectEditDialog.actions.undoRemove' : 'settings.providers.page.custom.models.remove')}</Button>}
          {draft.metadata?.[id] && <fieldset disabled={busy || removed.has(id) || draft.writable === false}>
            <MachineModelFields value={draft.metadata[id]} onChange={(value) => setDraft({ ...draft, metadata: { ...draft.metadata, [id]: value } })} />
          </fieldset>}
        </SettingsStackedField>)}
        {added.map((item) => <div key={item.row} className="space-y-2">
          {(['id', 'name'] as const).map((field) => {
            const text = t(field === 'id' ? 'settings.providers.page.custom.models.idLabel' : 'settings.providers.page.custom.models.nameLabel');
            return <SettingsStackedField key={field} label={text}>
              <Input required disabled={busy} aria-label={text} value={item[field]} onChange={(event) => {
                const value = event.target.value;
                setAdded((rows) => rows.map((row) => row.row === item.row ? { ...row, [field]: value } : row));
              }} />
            </SettingsStackedField>;
          })}
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAdded(added.filter((row) => row.row !== item.row))}>{t('settings.providers.page.custom.models.remove')}</Button>
        </div>)}
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAdded([...added, { row: generateUuid(), id: '', name: '' }])}>{t('settings.providers.page.custom.models.add')}</Button>
      </>}
      {failed && <p role="alert">{t(draft ? 'settings.providers.page.toast.customProviderSaveFailed' : 'settings.providers.page.toast.providerSourcesLoadFailed')}</p>}
      <div className="flex gap-2">
        <Button type="submit" aria-busy={busy} disabled={!draft || draft.writable === false || busy || (removed.size > 0 && enabledCount === 0)}><ButtonFeedback state={busy ? 'pending' : null}>{t('settings.providers.page.custom.actions.save')}</ButtonFeedback></Button>
        <Button type="button" disabled={busy} variant="ghost" onClick={onCancel}>{t('settings.common.actions.cancel')}</Button>
      </div>
    </form>
  </SettingsSection>;
}
