import React from 'react';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useDirectProxySignIn } from '@/hooks/useDirectProxySignIn';

type DirectProxySignInProps = {
  hostId?: string;
  hostUrl?: string;
  onContinue?: () => void;
};

export function DirectProxySignIn({ hostId, hostUrl, onContinue }: DirectProxySignInProps) {
  const { t } = useI18n();
  const titleId = React.useId();
  const {
    panel,
    address,
    busy,
    problem,
    note,
    canTurnOff,
    sectionRef,
    signIn,
    confirmIdentity,
    cancelConfirm,
    turnOff,
  } = useDirectProxySignIn({ hostId, hostUrl });

  if (panel.kind === 'hidden' || panel.kind === 'loading') return null;

  const stateText = (() => {
    switch (panel.kind) {
      case 'needs-sign-in':
        if (panel.note === 'not-completed') return t('directProxy.state.notCompleted');
        if (panel.note === 'timed-out') return t('directProxy.state.timedOut');
        if (panel.note === 'turned-off') return t('directProxy.state.turnedOff');
        return t('directProxy.state.needsSignIn');
      case 'waiting': return t('directProxy.state.waiting');
      case 'checking': return t('directProxy.state.checking');
      case 'confirm': return t('directProxy.state.confirm', { address, identity: panel.serverId });
      case 'signed-in': return t('directProxy.state.signedIn');
      case 'openchamber-sign-in': return t('directProxy.state.openChamberSignIn');
      case 'expired': return t('directProxy.state.expired');
      case 'identity-changed': return t('directProxy.state.identityChanged');
      case 'unreachable': return t('directProxy.state.unreachable');
      case 'not-openchamber': return t('directProxy.state.notOpenChamber');
      default: return '';
    }
  })();

  return (
    <section
      ref={sectionRef}
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      className="space-y-3 rounded-lg border border-border bg-background/50 p-3 text-start"
    >
      <div className="flex items-center gap-2">
        <Icon name="shield-keyhole" className="h-4 w-4 text-muted-foreground" />
        <h2 id={titleId} className="text-sm font-medium text-foreground">{t('directProxy.title')}</h2>
      </div>
      <p className="typography-meta text-muted-foreground">{t('directProxy.description')}</p>
      <p
        role="status"
        aria-live="polite"
        className={cn(
          'typography-meta flex items-start gap-1.5',
          problem ? 'text-[var(--status-error)]' : 'text-muted-foreground',
        )}
      >
        {busy && <Icon name="loader-4" className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />}
        <span>{stateText}</span>
      </p>

      <div className="flex flex-col gap-2">
        {(panel.kind === 'needs-sign-in' || panel.kind === 'unreachable' || panel.kind === 'not-openchamber') && (
          <Button onClick={() => void signIn()} className="w-full">
            <Icon name="key" className="h-4 w-4" />
            {note === 'timed-out' ? t('directProxy.action.tryAgain') : t('directProxy.action.signIn')}
          </Button>
        )}
        {panel.kind === 'expired' && (
          <Button onClick={() => void signIn()} className="w-full">
            <Icon name="key" className="h-4 w-4" />
            {t('directProxy.action.signInAgain')}
          </Button>
        )}
        {panel.kind === 'confirm' && (
          <>
            <Button data-confirm-action onClick={() => void confirmIdentity()} className="w-full">
              <Icon name="shield-check" className="h-4 w-4" />
              {t('directProxy.action.useServer')}
            </Button>
            <Button variant="outline" onClick={cancelConfirm} className="w-full">
              {t('directProxy.action.cancel')}
            </Button>
          </>
        )}
        {(panel.kind === 'signed-in' || panel.kind === 'openchamber-sign-in') && onContinue && (
          <Button onClick={onContinue} className="w-full">
            {t('directProxy.action.continue')}
          </Button>
        )}
        {canTurnOff && (
          <Button variant="ghost" size="sm" onClick={() => void turnOff()} className="w-full text-muted-foreground">
            {t('directProxy.action.turnOff')}
          </Button>
        )}
      </div>
    </section>
  );
}
