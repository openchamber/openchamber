import { z } from 'zod';
export declare const providerLogoId: z.ZodString;
export declare function matchesProviderAction(pathname: string, action: 'logo' | 'auth' | 'removal-check'): boolean;
export declare const isProviderLogoWrite: (method: string, pathname: string) => boolean;
