export declare const parseVoiceList: (text: string) => string[];
export type VoiceListAnswer = {
    voices: string[];
    code?: undefined;
} | {
    code: 'unreachable' | 'redirected' | 'rejected_key' | 'list_too_large' | 'upstream_error';
};
export declare const listCustomServerVoices: (baseURL: string, { apiKey, providerKey }?: {
    apiKey?: string | undefined;
    providerKey?: string | undefined;
}, timeoutMs?: number) => Promise<VoiceListAnswer>;
