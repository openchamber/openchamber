import { z } from 'zod';
import { create } from 'zustand';
import type { IconName } from '@/components/icon/icons';

export const machineIcon = z.enum([
  'laptop', 'monitor', 'tower', 'mini', 'server',
  'cloud', 'cpu', 'terminal', 'container', 'globe',
  'apple', 'windows', 'linux', 'raspberry-pi', 'docker',
]);
export type MachineIconId = z.infer<typeof machineIcon>;
export const machineGlyphs = {
  laptop: 'machine-laptop',
  monitor: 'machine-monitor',
  tower: 'machine-tower',
  mini: 'machine-mini',
  server: 'machine',
  cloud: 'machine-cloud',
  cpu: 'machine-cpu',
  terminal: 'machine-terminal',
  container: 'machine-container',
  globe: 'machine-globe',
  apple: 'apple-fill',
  windows: 'windows-fill',
  linux: 'machine-linux',
  'raspberry-pi': 'machine-raspberry-pi',
  docker: 'machine-docker',
} as const satisfies Record<MachineIconId, IconName>;

export const useThisMachineIcon = create<MachineIconId>(() => 'server');
export const machineIconBinding = {
  read: useThisMachineIcon.getState,
  initial: useThisMachineIcon.getInitialState,
  write: (icon: MachineIconId) => useThisMachineIcon.setState(icon, true),
  autoSave: false,
};
