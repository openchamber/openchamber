import { z } from 'zod';
export declare const sshHostSchema: z.ZodString;
export declare const dockerHostOf: (setting: string | null | undefined) => string | null;
