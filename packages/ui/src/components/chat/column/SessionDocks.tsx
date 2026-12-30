import React from 'react';
import { useScopedBlockingForms, useScopedBlockingPermissions } from '@/sync/sync-context';
import { BtwPanel } from '../btw/BtwPanel';
import { btwHoldsDock, isBtwOpen, useBtwPanelState } from '../btw/useBtwPanelState';
import { FormDock } from '../FormDock';
import { PermissionDock } from '../PermissionDock';
import { useShownSession } from './useShownSession';
import { useSessionActivity } from '../composer/ui/activityDisclosure';

const ignoreExit = () => {};

export function SessionDocks({ directory: columnDirectory, hidden, onExitBtw }: {
    directory: string | undefined;
    hidden: boolean;
    onExitBtw?: () => void;
}) {
    const { session, early } = useShownSession();
    const activity = useSessionActivity();
    const { sessionId } = session;
    const directory = early ? session.directory ?? undefined : columnDirectory;
    const btw = useBtwPanelState(sessionId, directory);
    const permissions = useScopedBlockingPermissions(sessionId, directory);
    const forms = useScopedBlockingForms(sessionId, directory);
    const btwVisible = btwHoldsDock(btw, forms.length + permissions.length > 0);
    const covered = hidden || (onExitBtw !== undefined && (isBtwOpen(btw) || btwVisible));
    return (
        <React.Fragment key={sessionId ?? ''}>
            <PermissionDock sessionId={sessionId} directory={directory} hidden={covered} />
            <FormDock sessionId={sessionId} directory={directory} hidden={covered || (!activity && permissions.length > 0)} />
            {onExitBtw && sessionId ? <BtwPanel parentSessionId={sessionId} panel={btw} hidden={!btwVisible} onExit={early ? ignoreExit : onExitBtw} /> : null}
        </React.Fragment>
    );
}
