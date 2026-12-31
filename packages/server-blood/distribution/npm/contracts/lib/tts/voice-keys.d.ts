import { z } from 'zod';
type VoiceKeyKind = 'openai' | 'openaiCompatible' | 'stt';
export declare const speechServerOrigin: (address: string | undefined) => string | null;
export declare const voiceKeysPatchSchema: z.ZodObject<{
    openai: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<"">, z.ZodNull, z.ZodString]>>;
    openaiCompatible: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<"">, z.ZodNull, z.ZodString]>>;
    stt: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<"">, z.ZodNull, z.ZodString]>>;
}, z.core.$strict>;
export type VoiceKeysPatch = z.input<typeof voiceKeysPatchSchema>;
export declare const readVoiceKey: (kind: VoiceKeyKind) => string | undefined;
export declare const describeVoiceKeys: () => {
    [k: string]: boolean;
};
export declare const keyIdOf: (key: string) => string;
export declare const speechServerKeyId: () => string | undefined;
export declare const readSpeechServerKey: (address: string) => {
    keyId: string;
    approvedKey: string | undefined;
} | null;
export declare const approveSpeechServer: (address: string, keyId: string) => 'added' | 'kept' | 'refused';
export interface ApprovalSubject {
    id: string;
    key: string;
    credentialID?: string | undefined;
}
export declare const hasProviderServerGrant: (origin: string, provider: string | undefined) => boolean;
export declare const isProviderServerApproved: (provider: ApprovalSubject, origin: string) => boolean;
export declare const approveProviderServer: (provider: ApprovalSubject, address: string, keyId: string) => 'added' | 'kept' | 'refused';
export declare const updateVoiceKeys: (body: VoiceKeysPatch, speechServer?: string) => {
    [k: string]: boolean;
};
export {};
