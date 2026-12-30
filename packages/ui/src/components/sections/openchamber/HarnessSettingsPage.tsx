import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { SettingsSection, SettingsFieldRow } from '@/components/sections/shared/SettingsSection';
import { cn } from '@/lib/utils';
import { useHarnessSettings } from '@/hooks/useHarnessSettings';
import {
  draftFromConfig,
  draftToConfig,
  harnessStatusClass,
  type HarnessDraft,
} from '@/lib/harness/settingsDraft';

export function HarnessSettingsPage(): React.ReactNode {
  const { t } = useI18n();
  const {
    snapshots,
    configs,
    loading,
    busyId,
    error,
    setError,
    diagnostic,
    setDiagnostic,
    refreshAll,
    saveConfigs,
    removeConfig,
    showDiagnostic,
  } = useHarnessSettings();
  const [draft, setDraft] = React.useState<HarnessDraft | null>(null);
  const [saving, setSaving] = React.useState(false);

  const saveDraft = async () => {
    if (!draft) return;
    const config = draftToConfig(draft);
    if (!config) {
      setError(t('harness.settings.invalid'));
      return;
    }
    setSaving(true);
    try {
      const existingIndex = configs.findIndex((entry) => entry.id === config.id);
      const next = [...configs];
      const originalId = draft.originalId;
      if (originalId && originalId !== config.id) {
        const originalIndex = next.findIndex((entry) => entry.id === originalId);
        if (originalIndex !== -1) next.splice(originalIndex, 1);
      }
      if (existingIndex === -1) next.push(config);
      else next[existingIndex] = config;
      const refreshIds = [config.id];
      if (originalId && originalId !== config.id) refreshIds.push(originalId);
      const saved = await saveConfigs(next, refreshIds);
      if (saved) {
        setDraft(null);
        setError(null);
      }
    } finally {
      setSaving(false);
    }
  };

  const setDraftField = <K extends keyof HarnessDraft>(key: K, value: HarnessDraft[K]) => {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  };

  return (
    <>
      <SettingsSection
        title={t('harness.settings.title')}
        description={t('harness.settings.description')}
        headerAction={(
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void refreshAll()} disabled={loading}>
              <Icon name="refresh" className={cn('size-3.5', loading && 'animate-spin')} />
              {t('harness.settings.refresh')}
            </Button>
            <Button
              size="sm"
              onClick={() => setDraft({ originalId: null, id: '', kind: 'acp', label: '', command: '', env: '', enabled: true, order: '' })}
            >
              <Icon name="add" className="size-3.5" />
              {t('harness.settings.add')}
            </Button>
          </div>
        )}
      >
        {error ? <div className="rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-xs whitespace-pre-wrap text-foreground">{error}</div> : null}
        {loading && snapshots.length === 0 ? (
          <div className="text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : snapshots.length === 0 ? (
          <div className="text-sm text-muted-foreground">{t('harness.settings.empty')}</div>
        ) : (
          <div className="flex flex-col divide-y divide-[var(--interactive-border)]">
            {snapshots.map((snapshot) => {
              const config = configs.find((entry) => entry.id === snapshot.id);
              return (
                <div key={snapshot.id} className="flex flex-col gap-3 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-muted)] text-muted-foreground">
                        <Icon name="robot" className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">{snapshot.label}</span>
                          <span className="typography-micro text-muted-foreground">{snapshot.id} · {snapshot.kind}</span>
                          <span className={cn('typography-micro font-medium', harnessStatusClass(snapshot.status))}>{snapshot.status}</span>
                          {!snapshot.enabled ? <span className="typography-micro text-muted-foreground">{t('harness.settings.disabled')}</span> : null}
                        </div>
                        {snapshot.description ? <div className="mt-0.5 text-xs text-muted-foreground">{snapshot.description}</div> : null}
                        {snapshot.error ? (
                          <div className="mt-1 text-xs whitespace-pre-wrap text-[var(--status-error)]">
                            {snapshot.error.message}{snapshot.error.diagnostic ? `\n${snapshot.error.diagnostic}` : ''}
                          </div>
                        ) : null}
                        {snapshot.catalog ? (
                          <div className="mt-1 typography-micro text-muted-foreground">
                            {t('harness.settings.modelsCount', { count: snapshot.catalog.models.length })}
                            {snapshot.catalog.thinkingOptions.length > 0 ? ` · ${snapshot.catalog.thinkingOptions.map((option) => option.label).join(', ')}` : ''}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {snapshot.docsUrl ? (
                        <Button variant="ghost" size="sm" asChild>
                          <a href={snapshot.docsUrl} target="_blank" rel="noreferrer">
                            {t('harness.settings.openDocs')}
                            <Icon name="external-link" className="size-3.5" />
                          </a>
                        </Button>
                      ) : null}
                      {snapshot.diagnosticAvailable ? (
                        <Button variant="outline" size="sm" onClick={() => void showDiagnostic(snapshot)}>
                          {t('harness.settings.diagnostics')}
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDraft(draftFromConfig(config ?? {
                          id: snapshot.id,
                          kind: snapshot.kind,
                          label: snapshot.label,
                          command: snapshot.command,
                          enabled: snapshot.enabled,
                        }))}
                      >
                        {t('harness.settings.edit')}
                      </Button>
                      {config ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-[var(--status-error)]"
                          disabled={busyId === snapshot.id}
                          aria-label={t('harness.settings.remove')}
                          title={t('harness.settings.remove')}
                          onClick={() => void removeConfig(config.id)}
                        >
                          <Icon name="delete-bin" className="size-4" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SettingsSection>

      {draft ? (
        <Dialog open onOpenChange={(next) => { if (!next && !saving) setDraft(null); }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{draft.originalId ? t('harness.settings.editTitle', { name: draft.originalId }) : t('harness.settings.add')}</DialogTitle>
              <DialogDescription>{t('harness.settings.dialogDescription')}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <SettingsFieldRow label={t('harness.settings.id')} alignEnd={false}>
                <input
                  value={draft.id}
                  onChange={(event) => setDraftField('id', event.target.value)}
                  disabled={draft.originalId !== null}
                  className="w-full rounded-md border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-base)] disabled:opacity-60"
                  dir="ltr"
                />
              </SettingsFieldRow>
              <SettingsFieldRow label={t('harness.settings.kind')} alignEnd={false}>
                <input
                  value={draft.kind}
                  onChange={(event) => setDraftField('kind', event.target.value)}
                  disabled={draft.originalId !== null}
                  className="w-full rounded-md border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-base)] disabled:opacity-60"
                  dir="ltr"
                />
              </SettingsFieldRow>
              <SettingsFieldRow label={t('harness.settings.label')} alignEnd={false}>
                <input
                  value={draft.label}
                  onChange={(event) => setDraftField('label', event.target.value)}
                  className="w-full rounded-md border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-base)]"
                />
              </SettingsFieldRow>
              <SettingsFieldRow label={t('harness.settings.command')} alignEnd={false}>
                <textarea
                  value={draft.command}
                  onChange={(event) => setDraftField('command', event.target.value)}
                  rows={3}
                  placeholder={'pi'}
                  className="w-full rounded-md border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-base)]"
                  dir="ltr"
                />
              </SettingsFieldRow>
              <SettingsFieldRow label={t('harness.settings.env')} alignEnd={false}>
                <textarea
                  value={draft.env}
                  onChange={(event) => setDraftField('env', event.target.value)}
                  rows={3}
                  className="w-full rounded-md border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-base)]"
                  dir="ltr"
                />
              </SettingsFieldRow>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={draft.enabled} onChange={(event) => setDraftField('enabled', event.target.checked)} />
                  {t('harness.settings.enabled')}
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  {t('harness.settings.order')}
                  <input
                    value={draft.order}
                    onChange={(event) => setDraftField('order', event.target.value)}
                    inputMode="numeric"
                    className="w-20 rounded-md border border-[var(--interactive-border)] bg-background px-2 py-1 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-base)]"
                    dir="ltr"
                  />
                </label>
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(null)}>{t('harness.settings.cancel')}</Button>
              <Button size="sm" disabled={saving} onClick={() => void saveDraft()}>{t('harness.settings.save')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {diagnostic ? (
        <Dialog open onOpenChange={(next) => { if (!next) setDiagnostic(null); }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{t('harness.settings.diagnosticsTitle', { name: diagnostic.name })}</DialogTitle>
              <DialogDescription>{t('harness.settings.diagnosticsDescription')}</DialogDescription>
            </DialogHeader>
            {diagnostic.loading ? (
              <div className="text-sm text-muted-foreground">{t('common.loading')}</div>
            ) : diagnostic.error ? (
              <div className="whitespace-pre-wrap text-xs text-[var(--status-error)]">{diagnostic.error}</div>
            ) : (
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-[var(--surface-muted)] p-3 font-mono text-xs text-foreground">{diagnostic.data?.diagnostic ?? ''}</pre>
            )}
            <DialogFooter>
              <Button size="sm" onClick={() => setDiagnostic(null)}>{t('harness.settings.close')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
