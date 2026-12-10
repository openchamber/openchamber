import type { I18nKey } from '@/lib/i18n/store';
import { useI18n } from '@/lib/i18n/useI18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark, type NodeReach } from '@/lib/locations/nodes-store';

export const REACH_TEXT = {
  unreachable: 'sessions.sidebar.machines.reach.unreachable',
  needs_update: 'sessions.sidebar.machines.reach.needsUpdate',
  refused: 'sessions.sidebar.machines.reach.refused',
} satisfies Record<Exclude<NodeReach, 'online' | 'checking'>, I18nKey>;

export function useMachineActionUnavailable(directory: string | null | undefined): string | null {
  const { t } = useI18n();
  const id = nodeIdOfLocation(directory);
  const reach = useNodeMark(id)?.reach;
  if (!id || reach === 'online') return null;
  return t(reach && reach !== 'checking' ? REACH_TEXT[reach] : REACH_TEXT.unreachable);
}
