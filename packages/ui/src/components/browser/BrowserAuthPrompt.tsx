import React from 'react';

import { useZoneInteractive } from '@/components/layout/zoneInteractiveContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useBrowserAuthRequests, type BrowserAuthRequest, type BrowserCertificateRequest, type BrowserCredentials } from '@/hooks/useBrowserAuthRequests';
import { useShownAfter } from '@/hooks/useShownAfter';
import { toDisplayUrl } from '@/lib/browser/devTunnel';
import { getIntlLocale, useI18n } from '@/lib/i18n';
import { isSurfaceAttended, onSurfaceAttentionChange } from '@/lib/surfaceAttention';

const siteOf = (url: string): string => {
  const display = toDisplayUrl(url);
  try {
    return new URL(display).host || display;
  } catch {
    return display;
  }
};

type SignInFormProps = {
  request: BrowserAuthRequest;
  onAnswer: (credentials: BrowserCredentials | null) => void;
};

const SignInForm: React.FC<SignInFormProps> = ({ request, onAnswer }) => {
  const { t } = useI18n();
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const titleId = React.useId();

  return (
    <div
      className="oc-glass-backdrop absolute inset-0 z-10 flex items-center justify-center bg-surface-overlay/60 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) event.preventDefault(); }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="oc-window-corners oc-modal-shadow flex w-full max-w-sm flex-col gap-4 bg-background p-5"
        onSubmit={(event) => {
          event.preventDefault();
          onAnswer({ username, password });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          onAnswer(null);
        }}
      >
        <div className="flex flex-col gap-2">
          <h2 id={titleId} className="typography-ui-header break-all font-semibold leading-snug text-foreground">
            {t('contextPanel.browser.auth.title', { site: siteOf(request.url) })}
          </h2>
          {request.retry ? (
            <p role="alert" className="typography-meta text-[var(--status-error)]">{t('contextPanel.browser.auth.retry')}</p>
          ) : null}
        </div>
        <label className="flex flex-col gap-1 typography-ui-label text-foreground">
          {t('contextPanel.browser.auth.username')}
          <Input autoFocus autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 typography-ui-label text-foreground">
          {t('contextPanel.browser.auth.password')}
          <Input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => onAnswer(null)}>{t('dialog.common.actions.cancel')}</Button>
          <Button size="sm" type="submit">{t('contextPanel.browser.auth.signIn')}</Button>
        </div>
      </form>
    </div>
  );
};

const certificateErrorKeys = {
  'net::ERR_CERT_AUTHORITY_INVALID': 'contextPanel.browser.certificate.error.authority',
  'net::ERR_CERT_COMMON_NAME_INVALID': 'contextPanel.browser.certificate.error.name',
  'net::ERR_CERT_DATE_INVALID': 'contextPanel.browser.certificate.error.date',
} as const;

const CertificatePrompt: React.FC<{
  request: BrowserCertificateRequest;
  onAnswer: (trust: boolean) => void;
  visible: boolean;
}> = ({ request, onAnswer, visible }) => {
  const { t, locale } = useI18n();
  const titleId = React.useId();
  const errorId = React.useId();
  const shown = useZoneInteractive() && visible;
  const focused = React.useSyncExternalStore(onSurfaceAttentionChange, isSurfaceAttended);
  const canTrust = useShownAfter(shown && focused, 500);

  const focusCancel = React.useCallback((button: HTMLButtonElement | null) => {
    if (shown) button?.focus({ preventScroll: true });
  }, [shown]);

  const date = (seconds: number) => new Date(seconds * 1000).toLocaleString(getIntlLocale(locale), {
    dateStyle: 'medium', timeStyle: 'short',
  });
  const fields = [
    [t('contextPanel.browser.certificate.subject'), request.subject],
    [t('contextPanel.browser.certificate.issuer'), request.issuer],
    [t('contextPanel.browser.certificate.validFrom'), date(request.validStart)],
    [t('contextPanel.browser.certificate.validUntil'), date(request.validExpiry)],
    [t('contextPanel.browser.certificate.fingerprint'), request.fingerprint],
  ];

  return (
    <div
      className="oc-glass-backdrop absolute inset-0 z-10 flex items-center justify-center bg-surface-overlay/60 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) event.preventDefault(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={errorId}
        className="oc-window-corners oc-modal-shadow flex max-h-full w-full max-w-sm flex-col gap-3 overflow-y-auto bg-background p-5"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onAnswer(false);
          }
        }}
      >
        <div>
          <h2 id={titleId} className="typography-ui-header font-semibold text-foreground">
            {t('contextPanel.browser.certificate.title')}
          </h2>
          <bdi dir="ltr" className="typography-ui-label break-all text-foreground">{request.site}</bdi>
        </div>
        <p id={errorId} className="typography-meta text-foreground">{t(certificateErrorKeys[request.error])}</p>
        <p className="typography-meta text-muted-foreground">{t('contextPanel.browser.certificate.warning')}</p>
        <dl className="flex flex-col gap-1 typography-meta text-foreground">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-all"><bdi>{value || '—'}</bdi></dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap justify-end gap-2">
          <Button ref={focusCancel} size="sm" onClick={() => onAnswer(false)}>{t('dialog.common.actions.cancel')}</Button>
          <Button disabled={!canTrust} size="sm" variant="outline" className="h-auto min-h-7 min-w-0 max-w-full whitespace-normal" onClick={() => onAnswer(true)}>
            {t('contextPanel.browser.certificate.trust')}
          </Button>
        </div>
      </div>
    </div>
  );
};

export const BrowserAuthPrompt: React.FC<{
  webview: Parameters<typeof useBrowserAuthRequests>[0];
  visible: boolean;
}> = ({ webview, visible }) => {
  const { request, answer } = useBrowserAuthRequests(webview);
  if (!request) return null;
  if (request.kind === 'certificate') {
    return <CertificatePrompt key={request.requestId} request={request} onAnswer={(trust) => answer(request.requestId, { trust })} visible={visible} />;
  }
  return <SignInForm key={request.requestId} request={request} onAnswer={(credentials) => answer(request.requestId, { credentials })} />;
};
