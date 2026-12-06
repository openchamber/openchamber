import { nodeIdOfLocation, spaceIdOfLocation } from '@/lib/locations/location';

export const tunnelFailedHintKey = (directory: string) => {
  if (spaceIdOfLocation(directory) !== null) return 'contextPanel.browser.spaceTunnelFailedHint';
  return nodeIdOfLocation(directory) !== null ? 'contextPanel.browser.machineTunnelFailedHint' : 'contextPanel.browser.tunnelFailedHint';
};

export const unreachableTitleKey = (directory: string) => {
  if (spaceIdOfLocation(directory) !== null) return 'contextPanel.browser.spaceLoopback.title';
  return nodeIdOfLocation(directory) !== null ? 'contextPanel.browser.machineLoopback.title' : 'contextPanel.browser.remoteLoopback.title';
};
