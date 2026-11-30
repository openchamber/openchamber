import React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useBrowserAuthRequests, type BrowserAuthRequest, type BrowserCredentials } from '@/hooks/useBrowserAuthRequests';
import { toDisplayUrl } from '@/lib/browser/devTunnel';
import { useI18n } from '@/lib/i18n';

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

export const BrowserAuthPrompt: React.FC<{ webview: Parameters<typeof useBrowserAuthRequests>[0] }> = ({ webview }) => {
  const { request, answer } = useBrowserAuthRequests(webview);
  return request ? <SignInForm key={request.requestId} request={request} onAnswer={answer} /> : null;
};
