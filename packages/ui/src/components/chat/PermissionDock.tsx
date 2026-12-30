import React from 'react';
import { AnimatePresence } from 'motion/react';
import { ComposerFloatingPanel } from './composer/ui/ComposerFloatingPanel';
import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import type { PermissionRequest } from '@/types/permission';
import { useScopedBlockingPermissions } from '@/sync/sync-context';
import { blockingRequestKey } from '@/sync/scoped-blocking-requests';
import { useRequestReveal } from '@/sync/request-reveal';
import {
    PermissionActions,
    PermissionRequestContent,
} from './PermissionCard';
import { getPermissionToolPresentation } from './permissionToolPresentation';
import { usePermissionResponse } from './usePermissionResponse';
import { useIsRequestFromSubagent } from './requestSource';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { ActivityItem } from './composer/ui/SessionActivity';
import { ActivityDisclosure, useSessionActivity } from './composer/ui/activityDisclosure';


interface PermissionDockProps {
    sessionId: string | null;
    directory?: string;
    hidden: boolean;
}

const PermissionDockView: React.FC<PermissionDockProps> = ({ sessionId, directory, hidden }) => {
    const permissions = useScopedBlockingPermissions(sessionId, directory);
    const { t } = useI18n();
    if (useSessionActivity()) {
        if (hidden || !permissions.length) return null;
        return (
            <ActivityItem kind="permission" icon="shield-check" label={t('chat.activity.permission')}
                requestKeys={permissions.map(p => blockingRequestKey(p.sessionID, p.id))}
                attention={blockingRequestKey(permissions[0].sessionID, permissions[0].id)} color="var(--status-warning)">
                <PermissionDockPanel permissions={permissions} />
            </ActivityItem>
        );
    }
    return (
        <AnimatePresence initial={false}>
            {hidden || permissions.length === 0 ? null : <PermissionDockPanel key="permissions" permissions={permissions} />}
        </AnimatePresence>
    );
};

const PermissionDockPanel: React.FC<{ permissions: PermissionRequest[] }> = ({ permissions }) => {
    const { t } = useI18n();
    const [selectedId, setSelectedId] = React.useState<string | null>(null);
    const [collapsed, setCollapsed] = React.useState(false);
    const disclosure = React.useContext(ActivityDisclosure);

    const permissionIds = React.useMemo(() => permissions.map((permission) => permission.id), [permissions]);
    useRequestReveal(permissionIds, React.useCallback((id: string) => {
        const request = permissions.find((permission) => permission.id === id);
        if (request) setSelectedId(blockingRequestKey(request.sessionID, request.id));
        setCollapsed(false);
        disclosure?.reveal();
    }, [permissions, disclosure]));

    const currentIndex = Math.max(0, permissions.findIndex((permission) => blockingRequestKey(permission.sessionID, permission.id) === selectedId));
    const current = permissions[currentIndex];

    return (
        <PermissionDockRequest
            key={blockingRequestKey(current.sessionID, current.id)}
            permission={current}
            permissions={permissions}
            currentIndex={currentIndex}
            collapsed={disclosure ? !disclosure.expanded : collapsed}
            onToggleCollapsed={disclosure?.toggle ?? (() => setCollapsed((value) => !value))}
            onSelect={(id) => setSelectedId(id)}
            t={t}
        />
    );
};

const PermissionDockRequest: React.FC<{
    permission: PermissionRequest;
    permissions: PermissionRequest[];
    currentIndex: number;
    collapsed: boolean;
    onToggleCollapsed: () => void;
    onSelect: (id: string) => void;
    t: ReturnType<typeof useI18n>['t'];
}> = ({ permission, permissions, currentIndex, collapsed, onToggleCollapsed, onSelect, t }) => {
    const { isResponding, responding, respond, denyReason, setDenyReason, actionsRef } = usePermissionResponse(permission);
    const isFromSubagent = useIsRequestFromSubagent(permission.sessionID);
    const tool = getPermissionToolPresentation(permission);
    const title = t('chat.permissionCard.title');

    return (
        <ComposerFloatingPanel
            role="dialog"
            ariaLabel={title}
            compact={collapsed}
            request={!collapsed}
            header={<div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                <Tooltip>
                <TooltipTrigger asChild>
                <button
                    type="button"
                    onClick={onToggleCollapsed}
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? t('chat.permissionDock.expandAria') : t('chat.permissionDock.collapseAria')}
                    className="flex min-w-0 flex-auto items-center gap-2 text-start text-muted-foreground transition-colors hover:text-foreground"
                >
                    <Icon name="shield-check" className="size-3.5 shrink-0 text-[var(--status-warning)]" />
                    <Icon name={collapsed ? 'arrow-up-s' : 'arrow-down-s'} className="size-4 shrink-0" />
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                        <span className="typography-ui-label min-w-0 truncate text-foreground">{title}</span>
                        {isFromSubagent ? (
                            <span className="typography-micro shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-muted-foreground">
                                {t('chat.questionCard.fromSubagent')}
                            </span>
                        ) : null}
                        {permissions.length > 1 ? (
                            <span className="typography-micro shrink-0 tabular-nums text-muted-foreground">
                                {t('chat.formDock.progress', { current: String(currentIndex + 1), total: String(permissions.length) })}
                            </span>
                        ) : null}
                    </span>
                </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{collapsed ? t('chat.permissionDock.expandAria') : t('chat.permissionDock.collapseAria')}</TooltipContent>
                </Tooltip>
                <div className="ms-auto flex flex-wrap items-center justify-end gap-x-2">
                    {!collapsed && permissions.length > 1 ? (
                        <div className="flex flex-wrap items-center justify-end gap-1" role="tablist">
                            {permissions.map((entry, index) => {
                                const label = t('chat.permissionDock.stepAria', { index: String(index + 1), tool: getPermissionToolPresentation(entry).name });
                                return (
                                    <Tooltip key={blockingRequestKey(entry.sessionID, entry.id)}>
                                        <TooltipTrigger asChild>
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={index === currentIndex}
                                                aria-label={label}
                                                onClick={() => onSelect(blockingRequestKey(entry.sessionID, entry.id))}
                                                className="flex size-4 items-center justify-center"
                                            >
                                                <span className={cn('block size-1.5 rounded-full transition-colors', index === currentIndex ? 'bg-foreground' : 'bg-foreground/15')} />
                                            </button>
                                        </TooltipTrigger>
                                        <TooltipContent side="top" sideOffset={6}>{label}</TooltipContent>
                                    </Tooltip>
                                );
                            })}
                        </div>
                    ) : null}
                    <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                        {tool.icon}
                        <span className="typography-meta font-medium">{tool.name}</span>
                    </span>
                </div>
            </div>}
        >
            {!collapsed ? (
                <div className="oc-request-body">
                    <ScrollableOverlay
                        className="px-1.5"
                        disableHorizontal
                        useScrollShadow
                        scrollShadowSize={16}
                    >
                        <PermissionRequestContent permission={permission} />
                    </ScrollableOverlay>
                    <PermissionActions
                        actionsRef={actionsRef}
                        permission={permission}
                        isResponding={isResponding}
                        responding={responding}
                        denyReason={denyReason}
                        onDenyReasonChange={setDenyReason}
                        onRespond={respond}
                        variant="dock"
                    />
                </div>
            ) : null}
        </ComposerFloatingPanel>
    );
};

export const PermissionDock = React.memo(PermissionDockView);
