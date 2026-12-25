import React from 'react';
import { useSessionAssistState } from '@/hooks/useSessionAssist';
import { useI18n } from '@/lib/i18n';

interface SessionRecapHintProps {
  sessionId: string;
  directory?: string;
  isMobile: boolean;
}

const plainRecap = (recap: string): string => recap
  .replace(/`([^`]+)`/g, '$1')
  .replace(/\*\*([^*]+)\*\*/g, '$1');

export const SessionRecapHint: React.FC<SessionRecapHintProps> = React.memo(({ sessionId, directory, isMobile }) => {
  const { visibleRecap } = useSessionAssistState(sessionId, directory);
  const { t } = useI18n();

  if (!visibleRecap) {
    return null;
  }

  return (
    <div className="oc-recap-hint pointer-events-none absolute inset-x-0 top-0">
      <div className="chat-message-column">
        <div aria-label={t('chat.recap.aria')}>
          <span className={`typography-meta text-muted-foreground ${isMobile ? 'line-clamp-3' : 'line-clamp-2'}`}>
            <span className="italic text-muted-foreground">{t('chat.recap.label')} </span>
            {plainRecap(visibleRecap)}
          </span>
        </div>
      </div>
    </div>
  );
});

SessionRecapHint.displayName = 'SessionRecapHint';
