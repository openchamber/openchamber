import { useI18n } from '@/lib/i18n/useI18n';
import { nodeIdOfLocation, spaceIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';

export const tunnelFailedHintKey = (directory: string) => {
  if (spaceIdOfLocation(directory) !== null) return 'contextPanel.browser.spaceTunnelFailedHint';
  return nodeIdOfLocation(directory) !== null ? 'contextPanel.browser.machineTunnelFailedHint' : 'contextPanel.browser.tunnelFailedHint';
};

export const unreachableTitleKey = (directory: string) => {
  if (spaceIdOfLocation(directory) !== null) return 'contextPanel.browser.spaceLoopback.title';
  return nodeIdOfLocation(directory) !== null ? 'contextPanel.browser.machineLoopback.title' : 'contextPanel.browser.remoteLoopback.title';
};

export const useMachineNameOf = (directory: string): string | null => {
  const { t } = useI18n();
  const nodeId = nodeIdOfLocation(directory);
  const mark = useNodeMark(nodeId);
  return nodeId === null ? null : mark?.name || t('sessions.sidebar.grouping.machineUnnamed');
};
