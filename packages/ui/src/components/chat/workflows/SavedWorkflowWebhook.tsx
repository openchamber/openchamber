import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { getCurrentIntlLocale } from '@/lib/i18n/intl';
import {
  registerWorkflowWebhookOnGitHub,
  rotateWorkflowWebhook,
  setWorkflowWebhookSecret,
  type SavedWorkflowWebhook as WebhookView,
  type WebhookTrigger,
} from '@/lib/workflows/api';
import { useSavedWorkflowsStore } from '@/lib/workflows/saved';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { CopyValueButton } from './WorkflowResultView';


const SERVICE_NAMES = new Map([
  ['github', 'GitHub'],
  ['gitlab', 'GitLab'],
  ['linear', 'Linear'],
  ['sentry', 'Sentry'],
  ['stripe', 'Stripe'],
  ['standard', 'Standard Webhooks'],
]);
const serviceName = (provider: string) => SERVICE_NAMES.get(provider) ?? provider;


const formatAt = (at: number) => new Intl.DateTimeFormat(getCurrentIntlLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at);

const OUTCOME_KEYS = {
  started: 'workflows.panel.webhook.outcome.started',
  queued: 'workflows.panel.webhook.outcome.queued',
  ping: 'workflows.panel.webhook.outcome.ping',
  duplicate: 'workflows.panel.webhook.outcome.duplicate',
  filtered: 'workflows.panel.webhook.outcome.filtered',
  refused: 'workflows.panel.webhook.outcome.refused',
  'too-large': 'workflows.panel.webhook.outcome.tooLarge',
  'rate-limited': 'workflows.panel.webhook.outcome.rateLimited',
  full: 'workflows.panel.webhook.outcome.full',
  outdated: 'workflows.panel.webhook.outcome.outdated',
  off: 'workflows.panel.webhook.outcome.off',
  failed: 'workflows.panel.webhook.outcome.failed',
  expired: 'workflows.panel.webhook.outcome.expired',
} as const;
const isKnownOutcome = (outcome: string): outcome is keyof typeof OUTCOME_KEYS => outcome in OUTCOME_KEYS;
const GOOD_OUTCOMES = new Set(['started', 'queued', 'ping', 'duplicate', 'filtered']);

const useWebhooksReadOnly = (trigger: WebhookTrigger) => {
  const forced = useEnterprisePolicyStore((state) => state.workflows.webhooksReadOnly);
  return forced || trigger.readOnly === true;
};

export const WebhookTriggerLine: React.FC<{ trigger: WebhookTrigger }> = ({ trigger }) => {
  const readOnly = useWebhooksReadOnly(trigger);
  const { t } = useI18n();
  const events = trigger.events?.join(', ');
  const text = trigger.webhook === 'generic'
    ? t('workflows.panel.webhook.triggerAny')
    : events
      ? t('workflows.panel.webhook.triggerEvents', { service: serviceName(trigger.webhook), events })
      : t('workflows.panel.webhook.trigger', { service: serviceName(trigger.webhook) });
  return (
    <div className="flex min-w-0 items-center gap-1.5 typography-micro text-muted-foreground">
      <Icon name="link" className="size-3 shrink-0" />
      <span className="min-w-0 truncate" dir="auto" title={text}>{text}</span>
      {readOnly ? (
        <>
          <span aria-hidden className="opacity-60">·</span>
          <span className="shrink-0 text-foreground">{t('workflows.panel.webhook.readOnly')}</span>
        </>
      ) : null}
    </div>
  );
};

export const WebhookWarning: React.FC<{ trigger: WebhookTrigger }> = ({ trigger }) => {
  const readOnly = useWebhooksReadOnly(trigger);
  const { t } = useI18n();
  const service = serviceName(trigger.webhook);
  const text = trigger.webhook === 'generic'
    ? (readOnly ? t('workflows.panel.webhook.warningAnyReadOnly') : t('workflows.panel.webhook.warningAny'))
    : (readOnly ? t('workflows.panel.webhook.warningReadOnly', { service }) : t('workflows.panel.webhook.warning', { service }));
  return (
    <div className="flex min-w-0 items-start gap-1.5 typography-micro" style={{ color: 'var(--status-warning)' }}>
      <Icon name="error-warning" className="mt-0.5 size-3 shrink-0" />
      <span className="min-w-0" dir="auto">{text}</span>
    </div>
  );
};

const CopyButton: React.FC<{ value: string; label: string }> = ({ value, label }) => {
  const { t } = useI18n();
  return <CopyValueButton size="xs" value={value} label={label} copiedLabel={t('workflows.panel.webhook.copied')} />;
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-w-0 items-center gap-2">
    <span className="w-16 shrink-0 typography-micro text-muted-foreground">{label}</span>
    <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
  </div>
);

const SecretField: React.FC<{ directory: string; name: string; webhook: WebhookView; service: string }> = ({ directory, name, webhook, service }) => {
  const { t } = useI18n();
  const load = useSavedWorkflowsStore((state) => state.load);
  const [shown, setShown] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [editing, setEditing] = React.useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await setWorkflowWebhookSecret({ directory, name, secret: draft.trim() });
      setDraft('');
      setEditing(false);
      await load(directory);
    } catch (error) {
      toast.error(t('workflows.panel.webhook.secretFailed'), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  if (webhook.secretFromService && (!webhook.secret || editing)) {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <Field label={t('workflows.panel.webhook.secret')}>
          <Input
            type="password"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t('workflows.panel.webhook.secretPlaceholder')}
            className="h-6 min-w-0 flex-1 font-mono typography-micro"
            autoComplete="off"
          />
          <Button type="button" size="xs" variant="outline" disabled={saving || draft.trim().length < 8} aria-busy={saving} onClick={() => void save()}>
            <ButtonFeedback state={saving ? 'pending' : null}>
              {t('workflows.panel.webhook.secretSave')}
            </ButtonFeedback>
          </Button>
        </Field>
        <span className="ps-[4.5rem] typography-micro text-muted-foreground" dir="auto">{t('workflows.panel.webhook.secretFromService', { service })}</span>
      </div>
    );
  }
  if (!webhook.secret) return null;
  return (
    <Field label={t('workflows.panel.webhook.secret')}>
      <code className="min-w-0 flex-1 truncate font-mono typography-micro text-foreground">{shown ? webhook.secret : '•'.repeat(24)}</code>
      <ButtonTooltip label={shown ? t('workflows.panel.webhook.secretHide') : t('workflows.panel.webhook.secretShow')} className="shrink-0">
        <Button type="button" size="xs" variant="ghost" onClick={() => setShown(!shown)} aria-label={shown ? t('workflows.panel.webhook.secretHide') : t('workflows.panel.webhook.secretShow')}>
          <Icon name={shown ? 'eye-off' : 'eye'} className="size-3.5" />
        </Button>
      </ButtonTooltip>
      <CopyButton value={webhook.secret} label={t('workflows.panel.webhook.secretCopy')} />
      {webhook.secretFromService ? (
        <ButtonTooltip label={t('workflows.panel.webhook.secretReplace')} className="shrink-0">
          <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(true)} aria-label={t('workflows.panel.webhook.secretReplace')}>
            <Icon name="key" className="size-3.5" />
          </Button>
        </ButtonTooltip>
      ) : null}
    </Field>
  );
};

const DeliveryLog: React.FC<{ log: WebhookView['log'] }> = ({ log }) => {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  if (log.length === 0) return <span className="typography-micro text-muted-foreground">{t('workflows.panel.webhook.logEmpty')}</span>;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <button type="button" className="flex items-center gap-1 self-start typography-micro text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="history" className="size-3 shrink-0" />
        {t('workflows.panel.webhook.log', { count: log.length })}
      </button>
      {open ? (
        <ul className="flex min-w-0 flex-col gap-0.5 ps-4">
          {log.map((entry, index) => {
            const label = isKnownOutcome(entry.outcome) ? t(OUTCOME_KEYS[entry.outcome]) : entry.outcome;
            const detail = [entry.event, entry.reason].filter(Boolean).join(' · ');
            return (
              <li key={`${entry.at}-${index}`} className="flex min-w-0 items-center gap-1.5 typography-micro text-muted-foreground" title={detail || undefined}>
                <span className="shrink-0 tabular-nums">{formatAt(entry.at)}</span>
                <span className="shrink-0" style={GOOD_OUTCOMES.has(entry.outcome) ? { color: 'var(--foreground)' } : { color: entry.outcome === 'failed' || entry.outcome === 'refused' ? 'var(--status-error)' : 'var(--status-warning)' }}>{label}</span>
                {detail ? <span className="min-w-0 truncate" dir="auto">{detail}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
};

export const SavedWorkflowWebhook: React.FC<{ directory: string; name: string; trigger: WebhookTrigger; webhook: WebhookView | null | undefined }> = ({ directory, name, trigger, webhook }) => {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirmDialog();
  const load = useSavedWorkflowsStore((state) => state.load);
  const [pending, setPending] = React.useState<'register' | 'rotate' | null>(null);
  const busy = pending !== null;
  const service = serviceName(trigger.webhook);

  if (!webhook) return <span className="typography-micro text-muted-foreground" dir="auto">{t('workflows.panel.webhook.notYet')}</span>;
  if (webhook.blocked) return <span className="typography-micro" style={{ color: 'var(--status-warning)' }} dir="auto">{t('workflows.panel.webhook.blocked')}</span>;

  const rotate = async () => {
    const confirmed = await confirm({
      title: t('workflows.panel.webhook.rotateTitle', { name }),
      message: webhook.github ? t('workflows.panel.webhook.rotateMessageGitHub', { repository: webhook.github }) : t('workflows.panel.webhook.rotateMessage'),
      action: t('workflows.panel.webhook.rotateAction'),
    });
    if (!confirmed) return;
    setPending('rotate');
    try {
      const result = await rotateWorkflowWebhook({ directory, name });
      if (result.githubError) toast.error(t('workflows.panel.webhook.githubFailed'), { description: result.githubError });
      await load(directory);
    } catch (error) {
      toast.error(t('workflows.panel.webhook.rotateFailed'), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setPending(null);
    }
  };

  const register = async () => {
    setPending('register');
    try {
      const { repository } = await registerWorkflowWebhookOnGitHub({ directory, name });
      toast.success(t('workflows.panel.webhook.githubDone', { repository }));
      await load(directory);
    } catch (error) {
      toast.error(t('workflows.panel.webhook.githubFailed'), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="oc-tile-inset flex min-w-0 flex-col gap-1.5 rounded-md px-2.5 py-2">
      {dialog}
      {webhook.relayUrl ? (
        <Field label={t('workflows.panel.webhook.address')}>
          <code className="min-w-0 flex-1 truncate font-mono typography-micro text-foreground" title={webhook.relayUrl}>{webhook.relayUrl}</code>
          <CopyButton value={webhook.relayUrl} label={t('workflows.panel.webhook.addressCopy')} />
        </Field>
      ) : null}
      <Field label={webhook.relayUrl ? t('workflows.panel.webhook.direct') : t('workflows.panel.webhook.address')}>
        <code className="min-w-0 flex-1 truncate font-mono typography-micro text-muted-foreground" title={webhook.directPath}>{webhook.directPath}</code>
        <CopyButton value={webhook.directPath} label={t('workflows.panel.webhook.addressCopy')} />
      </Field>
      <span className="typography-micro text-muted-foreground" dir="auto">
        {webhook.relayUrl ? t('workflows.panel.webhook.addressHint', { service }) : t('workflows.panel.webhook.noRelay')}
      </span>
      {trigger.webhook === 'generic' ? null : <SecretField directory={directory} name={name} webhook={webhook} service={service} />}
      {webhook.relayError ? (
        <span className="typography-micro" style={{ color: 'var(--status-error)' }} dir="auto">{t('workflows.panel.webhook.relayError', { error: webhook.relayError })}</span>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {trigger.webhook === 'github' ? (
          <Button type="button" size="xs" variant="outline" disabled={busy || !webhook.relayUrl} aria-busy={pending === 'register'} onClick={() => void register()}>
            <ButtonFeedback state={pending === 'register' ? 'pending' : null}>
              <Icon name="github" className="size-3.5" />
              {webhook.github ? t('workflows.panel.webhook.githubUpdate', { repository: webhook.github }) : t('workflows.panel.webhook.github')}
            </ButtonFeedback>
          </Button>
        ) : null}
        <Button type="button" size="xs" variant="ghost" disabled={busy} aria-busy={pending === 'rotate'} onClick={() => void rotate()}>
          <ButtonFeedback state={pending === 'rotate' ? 'pending' : null}>
            <Icon name="refresh" className="size-3.5" />
            {t('workflows.panel.webhook.rotate')}
          </ButtonFeedback>
        </Button>
      </div>
      <DeliveryLog log={webhook.log} />
    </div>
  );
};
