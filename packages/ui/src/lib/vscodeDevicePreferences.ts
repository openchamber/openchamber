import { z } from 'zod';

export const vscodeDevicePreferencesSchema = z.object({
  alwaysShowScrollbars: z.boolean(),
  animatedActivityIndicators: z.boolean(),
  questionsInChat: z.boolean(),
}).partial();

export type VSCodeDevicePreferences = z.infer<typeof vscodeDevicePreferencesSchema>;

export type VSCodeDevicePreferencesHost = {
  read: () => Promise<VSCodeDevicePreferences>;
  save: (changes: VSCodeDevicePreferences) => Promise<void>;
  onChange: (listener: (changes: VSCodeDevicePreferences) => void) => () => void;
};
