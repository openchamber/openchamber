import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSharedPageActionFit } from '@/hooks/useSharedPageActionFit';
import { openSessionInOwner } from '@/lib/contextWindow/panel';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { setReceivedPageArchived } from '@/lib/received-pages/api';
import { openSession } from '@/lib/router/openSessionFromRoute';
import { setSentPageArchived } from '@/lib/share-pages/api';
import { cn } from '@/lib/utils';

import type { SharedPageRoute } from '../pageRoute';
import { markReceivedPageArchived, useReceivedPagesStore } from '../received/receivedPagesStore';
import { markSentPageArchived, useSentPagesStore } from '../sentPagesStore';

function useArchived(route: SharedPageRoute): boolean | null {
  const receivedId = route.kind === 'received' ? route.receivedId : null;
  const sessionId = route.kind === 'sent' ? route.sessionId : null;
  const callId = route.kind === 'sent' ? route.callId : null;
  const received = useReceivedPagesStore((state) => {
    const page = receivedId ? state.pages?.find((entry) => entry.receivedId === receivedId) : undefined;
    return page ? Boolean(page.archivedAt) : null;
  });
  const sent = useSentPagesStore((state) => {
    const page = sessionId ? state.pages?.find((entry) => entry.sessionId === sessionId && entry.callId === callId) : undefined;
    return page ? page.archivedAt !== null : null;
  });
  return route.kind === 'received' ? received : sent;
}

const archive = async (route: SharedPageRoute, archived: boolean) => {
  if (route.kind === 'received') {
    await setReceivedPageArchived(route.receivedId, archived);
    markReceivedPageArchived(route.receivedId, archived ? Date.now() : null);
  } else {
    await setSentPageArchived(route.sessionId, route.callId, archived);
    markSentPageArchived(route.sessionId, route.callId, archived ? Date.now() : null);
  }
};

export type PageAction = {
  icon: IconName;
  label: string;
  variant: 'default' | 'outline' | 'chip' | 'ghost';
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  busy?: boolean;
};

export function SharedPageActions({ route, onOpenedChat, actions = [], children }: {
  route: SharedPageRoute;
  onOpenedChat?: () => void;
  actions?: PageAction[];
  children?: React.ReactNode;
}) {
  const { t } = useI18n();
  const archived = useArchived(route);
  const [busy, setBusy] = React.useState(false);

  const toggleArchive = async () => {
    if (archived === null || busy) return;
    setBusy(true);
    try {
      await archive(route, !archived);
    } catch {
      toast.error(t(archived ? 'chat.sharedPage.inbox.archive.restoreFailed' : 'chat.sharedPage.inbox.archive.failed'));
    } finally {
      setBusy(false);
    }
  };

  const trailing: PageAction[] = [];
  if (!isVSCodeRuntime()) {
    if (route.kind === 'sent') trailing.push({
      icon: 'chat-4', label: t('chat.sharePage.waiting.openChat'), variant: 'ghost',
      onClick: () => {
        onOpenedChat?.();
        const opening = openSessionInOwner(route.sessionId) ?? openSession(route.sessionId);
        void opening.catch(() => toast.error(t('chat.sharedPage.panel.openChatFailed')));
      },
    });
    if (archived !== null) trailing.push({
      icon: archived ? 'inbox-unarchive' : 'inbox-archive',
      label: t(archived ? 'chat.sharedPage.inbox.archive.restore' : 'chat.sharedPage.inbox.archive.archive'),
      variant: 'ghost', disabled: busy, busy, onClick: toggleArchive,
    });
  }
  if (!children && !actions.length && !trailing.length) return null;
  return <ActionRow actions={[...actions, ...trailing]} split={actions.length}>{children}</ActionRow>;
}

function ActionRow({ actions, split, children }: { actions: PageAction[]; split: number; children: React.ReactNode }) {
  const { row, full, compact } = useSharedPageActionFit();

  return (
    <div className="shrink-0 px-3 py-2 text-[0.8125rem]">
      <div ref={row} className="relative flex min-w-0 items-center gap-1.5">
        {children ? <div className="min-w-0 flex-1">{children}</div> : null}
        <div aria-hidden="true" className="invisible absolute inset-0 overflow-hidden">
          <div ref={full} className="flex w-max gap-1.5">
            {children ? <div className="w-40" /> : null}
            {actions.map(({ icon, label, variant }) => (
              <span key={icon} className={buttonVariants({ size: 'sm', variant, className: 'pointer-coarse:min-w-9' })}>
                <Icon name={icon} className="size-4" />{label}
              </span>
            ))}
          </div>
        </div>
        {actions.map(({ icon, label, variant, pressed, disabled, busy, onClick }, index) => (
          <Tooltip key={icon} disabled={!compact}>
            <TooltipTrigger asChild>
              <Button
                variant={variant}
                size="sm"
                className={cn('pointer-coarse:min-h-9 pointer-coarse:min-w-9', index === split && 'ms-auto')}
                aria-label={label}
                aria-pressed={pressed}
                aria-busy={busy}
                disabled={disabled}
                onClick={onClick}
              >
                {busy ? <Spinner aria-hidden /> : <Icon name={icon} className="size-4" />}
                {!compact && label}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">{label}</TooltipContent>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}
