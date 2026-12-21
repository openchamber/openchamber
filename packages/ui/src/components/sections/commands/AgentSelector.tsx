import React from 'react';
import type { Agent } from '@/lib/opencode/model';
import { agentLabel } from '@/lib/agentLabel';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAgentsStore, filterVisibleAgents } from '@/stores/useAgentsStore';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { useDeviceInfo } from '@/lib/device';
import { cn } from '@/lib/utils';
import { dropdownTriggerVariants, INLINE_DROPDOWN_TRIGGER_CLASS } from '@/components/ui/dropdown-trigger';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow } from '@/components/ui/MobileSheetList';
import { Icon } from "@/components/icon/Icon";
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { useOpenCodeReadiness } from '@/hooks/useOpenCodeReadiness';
import { useAgentColors } from '@/hooks/useAgentColors';
import { restingAgentColor } from '@/lib/agentColors';

interface AgentSelectorProps {
    agentName: string;
    onChange: (agentName: string) => void;
    className?: string;
    filter?: (agent: Agent) => boolean;
    dropdownPortalToBody?: boolean;
    directory?: string | null;
    loadFailed?: boolean;
}

export const AgentSelector: React.FC<AgentSelectorProps> = ({
    agentName,
    onChange,
    className,
    filter,
    dropdownPortalToBody = false,
    directory,
    loadFailed = false,
}) => {
    const { t } = useI18n();
    const getAgentColor = useAgentColors();
    const readiness = useOpenCodeReadiness('agents', directory, true);
    const isReady = readiness.isReady;
    const isUnavailable = readiness.isUnavailable || loadFailed;
    const configAgents = useConfigStore((state) => selectConfigAgentsForDirectory(state, directory));
    const agentsStoreAgents = useAgentsStore((state) => state.agents);
    const loadAgentsStore = useAgentsStore((state) => state.loadAgents);
    const loadConfigAgents = useConfigStore((state) => state.loadAgents);
    const rawAgents = React.useMemo(() => {
        if (directory !== undefined) return configAgents;
        if (Array.isArray(configAgents) && configAgents.length > 0) return configAgents;
        return Array.isArray(agentsStoreAgents) ? agentsStoreAgents : [];
    }, [configAgents, agentsStoreAgents, directory]);
    const selectedAgent = rawAgents.find((agent) => agent.name === agentName);
    const selectedAgentLabel = selectedAgent ? agentLabel(selectedAgent, t) : agentName;
    const agents = React.useMemo(() => {
        const visible = filterVisibleAgents(rawAgents);
        return filter ? visible.filter(filter) : visible;
    }, [rawAgents, filter]);
    const isMobile = useUIStore(state => state.isMobile);
    const { isMobile: deviceIsMobile } = useDeviceInfo();
    const isActuallyMobile = isMobile || deviceIsMobile;

    const [isMobilePanelOpen, setIsMobilePanelOpen] = React.useState(false);

    React.useEffect(() => {
        if (directory !== undefined) {
            void loadConfigAgents({ directory });
            return;
        }
        if (rawAgents.length > 0) return;
        void loadConfigAgents();
        void loadAgentsStore();
    }, [directory, rawAgents.length, loadConfigAgents, loadAgentsStore]);

    const closeMobilePanel = () => setIsMobilePanelOpen(false);

    const handleAgentChange = (newAgentName: string) => {
        onChange(newAgentName);
    };

    const renderMobileAgentPanel = () => {
        if (!isActuallyMobile) return null;

        return (
                <MobileOverlayPanel
                    open={isMobilePanelOpen}
                    onClose={closeMobilePanel}
                    title={t('settings.commands.agentSelector.title')}
                >
                <MobileSheetRow
                    selected={!agentName}
                    onClick={() => {
                        handleAgentChange('');
                        closeMobilePanel();
                    }}
                >
                    {t('settings.commands.agentSelector.notSelected')}
                </MobileSheetRow>
                {agents.map((agent) => (
                    <MobileSheetRow
                        key={agent.name}
                        selected={agent.name === agentName}
                        onClick={() => {
                            handleAgentChange(agent.name);
                            closeMobilePanel();
                        }}
                    >
                        {agentLabel(agent, t)}
                    </MobileSheetRow>
                ))}
            </MobileOverlayPanel>
        );
    };

    return (
        <>
            {isActuallyMobile ? (
                <button
                    type="button"
                    onClick={isReady ? () => setIsMobilePanelOpen(true) : undefined}
                    disabled={!isReady}
                    className={cn(
                        dropdownTriggerVariants({ size: 'mobile' }),
                        'w-fit max-w-full',
                        className
                    )}
                >
                    <div className="flex items-center gap-2">
                        {!isReady && !agentName ? (
                            <>
                                {isUnavailable ? <Icon name="error-warning" className="h-3.5 w-3.5 text-muted-foreground" /> : <Spinner className="h-3.5 w-3.5 text-muted-foreground" />}
                                <span className="typography-meta text-muted-foreground">{isUnavailable ? t('common.unavailable') : t('common.loading')}</span>
                            </>
                        ) : (
                            <>
                                <Icon name="robot-2" className="h-3.5 w-3.5 text-muted-foreground" />
                                <span className="typography-meta font-medium text-foreground">
                                    {selectedAgentLabel || t('settings.commands.agentSelector.selectAgentPlaceholder')}
                                </span>
                            </>
                        )}
                    </div>
                    <Icon name="arrow-down-s" className="h-3 w-3 text-muted-foreground" />
                </button>
            ) : !isReady ? (
                <div className={cn(
                    className,
                    'flex h-8 w-max max-w-full min-w-0 items-center gap-1.5 rounded-md border-0 bg-transparent dark:bg-transparent px-1.5 -ms-1.5 shadow-none opacity-60',
                )}>
                    {agentName ? (
                        <Icon
                            name="ai-agent"
                            className="size-4 flex-shrink-0"
                            style={{ color: restingAgentColor(getAgentColor(agentName).color) }}
                        />
                    ) : isUnavailable ? (
                        <Icon name="error-warning" className="size-4 text-muted-foreground flex-shrink-0" />
                    ) : (
                        <Spinner className="size-4 text-muted-foreground flex-shrink-0" />
                    )}
                    <span className="typography-meta font-medium whitespace-nowrap text-muted-foreground">
                        {selectedAgentLabel || (isUnavailable ? t('common.unavailable') : t('common.loading'))}
                    </span>
                    <Icon name="arrow-down-s" className="size-4 flex-shrink-0 text-muted-foreground" />
                </div>
            ) : (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button type="button" className={cn(
                            className,
                            INLINE_DROPDOWN_TRIGGER_CLASS,
                            'gap-1.5 px-1.5 -ms-1.5 cursor-pointer hover:bg-interactive-hover/50',
                        )}>
                            <Icon
                                name="ai-agent"
                                className={cn('size-4 flex-shrink-0', !agentName && 'text-muted-foreground')}
                                style={agentName ? { color: restingAgentColor(getAgentColor(agentName).color) } : undefined}
                            />
                            <span className={cn('typography-meta max-w-[min(48vw,16rem)] truncate text-start font-medium', agentName ? 'text-foreground' : 'text-muted-foreground')}>
                                {selectedAgentLabel || t('settings.commands.agentSelector.notSelected')}
                            </span>
                            <Icon name="arrow-down-s" className="size-4 flex-shrink-0 text-muted-foreground" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="max-w-[300px]" portalToBody={dropdownPortalToBody}>
                        <DropdownMenuItem
                            className="typography-meta"
                            onSelect={() => handleAgentChange('')}
                        >
                            <span className="text-muted-foreground">{t('settings.commands.agentSelector.notSelected')}</span>
                        </DropdownMenuItem>
                        {agents.map((agent) => (
                            <DropdownMenuItem
                                key={agent.name}
                                className="typography-meta flex items-center gap-2"
                                onSelect={() => handleAgentChange(agent.name)}
                            >
                                 <span aria-hidden="true" className="h-1 w-1 flex-shrink-0 rounded-full" style={{ background: getAgentColor(agent.name).color }} />
                                <span className="font-medium flex-1 truncate">{agentLabel(agent, t)}</span>
                                {agent.name === agentName ? <Icon name="check" className="size-4 flex-shrink-0 text-inherit" /> : null}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {renderMobileAgentPanel()}
        </>
    );
};
