import React from 'react';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import type { AccountBrowserStep as Step } from '@/hooks/useAccountBrowserStep';
import { useQrDataUrl } from '@/hooks/useQrDataUrl';
import type { BrowserStepProblem, BrowserStepView } from '@/lib/account/browserLogin';
import { problemKey } from './accountSignInText';
import { useI18n } from '@/lib/i18n';

const NEW_CODE: ReadonlySet<BrowserStepProblem> = new Set(['denied', 'enrolment_expired', 'enrolment_failed']);

const groupedMatch = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const CodePanel: React.FC<{ view: Extract<BrowserStepView, { kind: 'code' }> }> = ({ view }) => {
  const { t, locale } = useI18n();
  const qr = useQrDataUrl(view.match ? null : view.link);
  const time = new Date(view.expiresAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (view.match) {
    return (
      <div className="flex flex-col items-center gap-1 text-center">
        <p className="typography-ui-label text-foreground">{t('sessionAuth.account.browser.matchTitle')}</p>
        <p className="typography-meta text-muted-foreground">{t('sessionAuth.account.browser.matchDescription')}</p>
        <p className="font-mono text-3xl tracking-widest text-foreground" aria-live="polite">{groupedMatch(view.match)}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <p className="typography-ui-label text-foreground">{t('sessionAuth.account.browser.title')}</p>
      <p className="typography-meta text-muted-foreground">{t('sessionAuth.account.browser.description')}</p>
      {qr ? <img src={qr} alt={t('sessionAuth.account.browser.qrAlt')} className="size-44 rounded-md bg-white p-1" /> : null}
      <p className="typography-micro text-muted-foreground">{t('sessionAuth.account.browser.codeLabel')}</p>
      <code className="select-all rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-1.5 font-mono text-lg tracking-widest text-foreground">
        {view.code}
      </code>
      <p className="typography-micro text-muted-foreground">
        {t('sessionAuth.account.browser.waiting')} · {t('sessionAuth.account.browser.expires', { time })}
      </p>
    </div>
  );
};

export const AccountBrowserStep: React.FC<{ step: Step; tunnel: boolean }> = ({ step, tunnel }) => {
  const { t } = useI18n();
  const { view } = step;
  if (!view || view.kind === 'done') return null;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      {view.kind === 'working' ? (
        <p className="flex items-center gap-2 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          {t('sessionAuth.account.browser.working')}
        </p>
      ) : null}
      {view.kind === 'code' ? <CodePanel view={view} /> : null}
      {view.kind === 'problem' ? (
        <p role="alert" className="typography-meta text-center text-destructive">{t(problemKey(view.reason, tunnel))}</p>
      ) : null}
      <div className="flex gap-2">
        {view.kind === 'problem' ? (
          <Button type="button" size="sm" onClick={step.retry}>
            {t(NEW_CODE.has(view.reason) ? 'sessionAuth.account.browser.newCode' : 'sessionAuth.account.browser.retry')}
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" onClick={step.cancel}>{t('sessionAuth.account.browser.cancel')}</Button>
      </div>
    </div>
  );
};
