import React from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { FileTreeChevron } from '@/components/views/files/FileTreeRowParts';
import { LeadAvatarIcon } from '@/components/session/LeadAvatarIcon';
import type { SessionLeadAvatar } from '@/lib/sessionLead';

type SessionRowChevronProps = {
  expanded: boolean;
  onToggle: () => void;
};

export function SessionTreeChevron({ expanded, onToggle }: SessionRowChevronProps): React.ReactNode {
  const { t } = useI18n();
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={(event) => {
        event.stopPropagation();
        event.currentTarget.blur();
        onToggle();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          onToggle();
        }
      }}
      className="inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={expanded
        ? t('sessions.sidebar.session.subsessions.collapse')
        : t('sessions.sidebar.session.subsessions.expand')}
      aria-expanded={expanded}
    >
      <FileTreeChevron expanded={expanded} />
    </span>
  );
}

export function SessionLeadToggle({ expanded, onToggle }: SessionRowChevronProps): React.ReactNode {
  const { t } = useI18n();
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={(event) => {
        event.stopPropagation();
        event.currentTarget.blur();
        onToggle();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          onToggle();
        }
      }}
      className="oc-row-lead-toggle absolute inset-0 inline-flex items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
      aria-label={expanded
        ? t('sessions.sidebar.session.subsessions.collapse')
        : t('sessions.sidebar.session.subsessions.expand')}
      aria-expanded={expanded}
    >
      <FileTreeChevron expanded={expanded} />
    </span>
  );
}

export function SessionSlotWithChevron({ mark, chevron, alwaysShowActions }: { mark: React.ReactNode; chevron: React.ReactNode | null; alwaysShowActions: boolean }): React.ReactNode {
  if (!chevron) return <span className="inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center">{mark}</span>;
  return (
    <span className="relative inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center">
      <span className={cn('inline-flex items-center justify-center', !alwaysShowActions && 'group-hover:opacity-0 group-has-[:focus-visible]:opacity-0')}>{mark}</span>
      <span className={cn('absolute inset-0 inline-flex items-center justify-center opacity-0', !alwaysShowActions && 'group-hover:opacity-100 group-has-[:focus-visible]:opacity-100')}>{chevron}</span>
    </span>
  );
}

export function SessionLeadSlot({ sessionId, avatar, chevron, alwaysShowActions }: { sessionId: string; avatar: SessionLeadAvatar; chevron: React.ReactNode | null; alwaysShowActions: boolean }): React.ReactNode {
  const { t } = useI18n();
  const flag = <LeadAvatarIcon sessionId={sessionId} avatar={avatar} className="h-3.5 w-3.5" role="img" aria-label={t('sessions.sidebar.session.leadMark')} aria-hidden={false} />;
  return <SessionSlotWithChevron mark={flag} chevron={chevron} alwaysShowActions={alwaysShowActions} />;
}
