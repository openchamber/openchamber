import React from 'react';

import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ProseTextarea } from '@/components/ui/prose-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n/messages/en';
import type { JsonValue } from '@/lib/opencode/model';
import {
  draftWorkflowArgs,
  hasWorkflowArgs,
  readWorkflowArgs,
  type WorkflowArgDraft,
  type WorkflowArgs,
  type WorkflowArgsProblem,
  type WorkflowArgsSpec,
  type WorkflowArgSpec,
} from '@/lib/workflows/args';

export type WorkflowRunRequest = {
  title: string;
  notes: string[];
  spec: WorkflowArgsSpec | null;
  from?: JsonValue;
  run: (args: WorkflowArgs | undefined) => Promise<void>;
};

const PROBLEM_KEYS = {
  required: 'workflows.panel.args.required',
  number: 'workflows.panel.args.number',
  integer: 'workflows.panel.args.integer',
  choice: 'workflows.panel.args.choice',
} as const satisfies Record<WorkflowArgsProblem['kind'], I18nKey>;

const ArgField: React.FC<{
  name: string;
  spec: WorkflowArgSpec;
  draft: WorkflowArgDraft;
  onText: (value: string) => void;
  onFlag: (value: boolean) => void;
}> = ({ name, spec, draft, onText, onFlag }) => {
  const { t } = useI18n();
  const id = `workflow-arg-${name}`;
  const label = (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="font-mono typography-meta text-foreground" dir="ltr">{name}</span>
      {!spec.required && spec.type !== 'boolean' ? <span className="typography-micro text-muted-foreground">{t('workflows.panel.args.optional')}</span> : null}
    </span>
  );
  const hint = spec.description ? <span className="typography-micro text-muted-foreground" dir="auto">{spec.description}</span> : null;
  if (spec.type === 'boolean') {
    return (
      <div className="flex min-w-0 items-start justify-between gap-3">
        <label htmlFor={id} className="flex min-w-0 flex-col gap-0.5">{label}{hint}</label>
        <Switch id={id} checked={draft.flags[name] === true} onCheckedChange={onFlag} />
      </div>
    );
  }
  const text = draft.text[name] ?? '';
  const choices = spec.type !== 'array' ? spec.enum : undefined;
  const LongField = spec.type === 'text' ? ProseTextarea : Textarea;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="flex min-w-0 flex-col gap-0.5">{label}{hint}</label>
      {choices ? (
        <Select value={text} onValueChange={(next: string) => onText(next)}>
          <SelectTrigger id={id} className="w-fit max-w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {choices.map((choice) => <SelectItem key={String(choice)} value={String(choice)}>{String(choice)}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : spec.type === 'text' || (spec.type === 'array' && (spec.items ?? 'string') === 'string') ? (
        <LongField id={id} value={text} onChange={(event) => onText(event.target.value)} rows={4} placeholder={spec.type === 'array' ? t('workflows.panel.args.lineHint') : undefined} />
      ) : (
        <Input
          id={id}
          value={text}
          inputMode={spec.type === 'number' || spec.type === 'integer' ? 'decimal' : undefined}
          placeholder={spec.type === 'array' ? t('workflows.panel.args.listHint') : undefined}
          onChange={(event) => onText(event.target.value)}
        />
      )}
    </div>
  );
};

export const WorkflowRunDialog: React.FC<{ request: WorkflowRunRequest | null; onClose: () => void }> = ({ request, onClose }) => {
  const { t } = useI18n();
  const spec = request && hasWorkflowArgs(request.spec) ? request.spec : null;
  const [draft, setDraft] = React.useState<WorkflowArgDraft>({ text: {}, flags: {} });
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [shown, setShown] = React.useState<WorkflowRunRequest | null>(null);
  if (shown !== request) {
    setShown(request);
    setDraft(spec ? draftWorkflowArgs(spec, request?.from) : { text: {}, flags: {} });
    setError(null);
    setBusy(false);
  }

  const submit = async () => {
    if (!request) return;
    let args: WorkflowArgs | undefined;
    if (spec) {
      const read = readWorkflowArgs(spec, draft);
      if (read.problem) {
        setError(t(PROBLEM_KEYS[read.problem.kind], { name: read.problem.name }));
        return;
      }
      args = read.args;
    }
    setBusy(true);
    setError(null);
    try {
      await request.run(args);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          <DialogDescription className="flex flex-col gap-1">
            {request?.notes.map((note) => <span key={note}>{note}</span>)}
          </DialogDescription>
        </DialogHeader>
        {spec ? (
          <form
            className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto py-1"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {Object.entries(spec).map(([name, arg]) => (
              <ArgField
                key={name}
                name={name}
                spec={arg}
                draft={draft}
                onText={(value) => setDraft((current) => ({ ...current, text: { ...current.text, [name]: value } }))}
                onFlag={(value) => setDraft((current) => ({ ...current, flags: { ...current.flags, [name]: value } }))}
              />
            ))}
          </form>
        ) : null}
        {error ? <p className="typography-meta" style={{ color: 'var(--status-error)' }} dir="auto">{error}</p> : null}
        <DialogFooter>
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>{t('dialog.common.actions.cancel')}</Button>
          <Button size="sm" disabled={busy} aria-busy={busy} onClick={() => void submit()}><ButtonFeedback state={busy ? 'pending' : null}>{t('workflows.panel.saved.confirmAction')}</ButtonFeedback></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
