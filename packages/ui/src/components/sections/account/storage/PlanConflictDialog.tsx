import React from 'react';

import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui';
import { usePlanConflict } from '@/hooks/usePlanConflict';
import { StorageRequestError, type AccountStorageBackend, type PlanConflict } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';
import { mergePlanText, type PlanSide as Side } from '@/lib/account/planMerge';
import { cn } from '@/lib/utils';

type ConflictChunk = Extract<PlanConflict['chunks'][number], { type: 'conflict' }>;

const Version: React.FC<{ label: string; lines: string[]; chosen: boolean; onChoose: () => void }> = ({ label, lines, chosen, onChoose }) => {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={cn(
        'oc-control-focus min-w-0 flex-1 rounded-[var(--oc-radius-tile)] p-2 text-start outline-none transition-colors forced-colors:border',
        chosen ? 'bg-[var(--interactive-selection)]' : 'oc-tile oc-tile-hover',
      )}
    >
      <span className="typography-meta text-muted-foreground">{label}</span>
      <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono typography-meta text-foreground">
        {lines.length > 0 ? lines.join('') : t('settings.account.storage.conflict.removed')}
      </pre>
    </button>
  );
};

export const PlanConflictDialog: React.FC<{
  backend: AccountStorageBackend;
  target: { key: string; title: string } | null;
  onClose: () => void;
}> = ({ backend, target, onClose }) => {
  const { t } = useI18n();
  const view = usePlanConflict(backend, target?.key ?? null);
  const [choices, setChoices] = React.useState<(Side | undefined)[]>([]);
  const [step, setStep] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const conflicts = view.state === 'ready' ? view.conflict.chunks.filter((chunk): chunk is ConflictChunk => chunk.type === 'conflict') : [];
  const current = conflicts[step];
  const merged = view.state === 'ready' ? mergePlanText(view.conflict.chunks, choices) : null;

  const close = () => {
    setChoices([]);
    setStep(0);
    onClose();
  };

  const choose = (side: Side) => {
    setChoices((previous) => {
      const next = [...previous];
      next[step] = side;
      return next;
    });
    if (step < conflicts.length - 1) setStep(step + 1);
  };

  const resolve = async () => {
    if (view.state !== 'ready' || merged === null || !target) return;
    setSaving(true);
    try {
      await backend.resolvePlan(target.key, view.conflict.token, view.conflict.local, merged);
      toast.success(t('settings.account.storage.conflict.resolved'));
      close();
    } catch (error) {
      toast.error(error instanceof StorageRequestError && error.code !== 'failed' ? t('settings.account.storage.conflict.changed') : t('settings.account.storage.conflict.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('settings.account.storage.conflict.title', { title: target?.title ?? '' })}</DialogTitle>
          <DialogDescription>{t('settings.account.storage.conflict.description')}</DialogDescription>
        </DialogHeader>
        {view.state === 'loading' ? <p className="typography-meta text-muted-foreground">{t('settings.account.storage.checking')}</p> : null}
        {view.state === 'gone' ? <p className="typography-meta text-muted-foreground">{t('settings.account.storage.conflict.gone')}</p> : null}
        {current ? (
          <div className="space-y-2">
            <p className="typography-meta text-muted-foreground">{t('settings.account.storage.conflict.part', { index: step + 1, count: conflicts.length })}</p>
            <div className="flex flex-col gap-2 @md:flex-row">
              <Version label={t('settings.account.storage.conflict.thisMachine')} lines={current.local} chosen={choices[step] === 'local'} onChoose={() => choose('local')} />
              <Version label={t('settings.account.storage.conflict.otherMachine')} lines={current.remote} chosen={choices[step] === 'remote'} onChoose={() => choose('remote')} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="chip" aria-pressed={choices[step] === 'both'} onClick={() => choose('both')}>{t('settings.account.storage.conflict.both')}</Button>
              {conflicts.length > 1 ? (
                <>
                  <Button size="sm" variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>{t('settings.account.storage.conflict.previous')}</Button>
                  <Button size="sm" variant="ghost" disabled={step >= conflicts.length - 1} onClick={() => setStep(step + 1)}>{t('settings.account.storage.conflict.next')}</Button>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>{t('dialog.common.actions.cancel')}</Button>
          <Button aria-busy={saving} disabled={saving || merged === null} onClick={() => void resolve()}><ButtonFeedback state={saving ? 'pending' : null}>{t('settings.account.storage.conflict.resolve')}</ButtonFeedback></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
