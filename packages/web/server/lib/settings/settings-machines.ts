import { z } from 'zod';
import { machineIcon } from '../node-self/machine-icon.js';
import type { SettingsDocument } from './settings-helpers.js';

export const sanitizeMachineSettings = (candidate: SettingsDocument) => {
  const slots = z.number().int().min(1).max(64).safeParse(candidate.nodeAgentSlots);
  const icon = machineIcon.safeParse(candidate.nodeIcon);
  const root = z.string().max(4096).trim().safeParse(candidate.nodeProjectsRoot);
  const domain = z.string().max(512).trim().safeParse(candidate.machinePreviewDomain);
  return {
    ...(slots.success && { nodeAgentSlots: slots.data }),
    ...(icon.success && { nodeIcon: icon.data }),
    ...(root.success && { nodeProjectsRoot: root.data }),
    ...(domain.success && { machinePreviewDomain: domain.data }),
  };
};
