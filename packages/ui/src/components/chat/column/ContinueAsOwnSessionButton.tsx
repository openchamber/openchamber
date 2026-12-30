import React from 'react';
import { continueAsOwnSession } from '@/components/session/continueAsOwnSession';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useTransientFlag } from '@/hooks/useTransientFlag';
import { useI18n } from '@/lib/i18n';
import { canContinueAsOwnSession } from '@/lib/sessionWorkLineage';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSession } from '@/sync/sync-context';
import { useShownSession } from './useShownSession';

export const ContinueAsOwnSessionButton: React.FC = () => {
    const { t } = useI18n();
    const { sessionId, directory } = useShownSession().session;
    const listed = useGlobalSessionsStore((state) => sessionId ? state.entityById.get(sessionId) : undefined);
    const session = useSession(sessionId, directory ?? undefined) ?? listed;
    const [copying, setCopying] = React.useState(false);
    const [copied, confirmCopied] = useTransientFlag();
    if (!canContinueAsOwnSession(session)) return null;
    return (
        <Button
            variant="ghost"
            size="sm"
            disabled={copying || copied}
            aria-busy={copying}
            onClick={async () => {
                setCopying(true);
                await continueAsOwnSession(session, t, confirmCopied);
                setCopying(false);
            }}
            className="typography-meta -my-1.5 h-auto min-h-7 max-w-full whitespace-normal py-1 text-[var(--primary-text)]"
        >
            <ButtonFeedback state={copying ? 'pending' : copied ? 'success' : null}>{t('sessions.sidebar.session.menu.continueAsOwnSession')}</ButtonFeedback>
        </Button>
    );
};
