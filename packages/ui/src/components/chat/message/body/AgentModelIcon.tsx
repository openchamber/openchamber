import { Icon } from '@/components/icon/Icon';
import { useAgentColors } from '@/hooks/useAgentColors';

export function AgentModelIcon({ agentName }: { agentName: string | undefined }) {
    const getAgentColor = useAgentColors();
    return <Icon name="brain-ai-3" className="size-[0.8125rem] flex-shrink-0" style={{ color: getAgentColor(agentName).color }} />;
}
