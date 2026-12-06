import type { Integration as IntegrationInfo } from '@/lib/opencode/model';
import { resolveQuotaProviderId } from '@/components/chat/work-status/usageHeadline';

export const hasClaudeConnection = (integrations: readonly Pick<IntegrationInfo, 'id' | 'connections'>[]): boolean =>
  integrations.some((integration) => resolveQuotaProviderId(integration.id) === 'claude' && integration.connections.length > 0);
