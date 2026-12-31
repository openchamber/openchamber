export interface SayVoice {
    name: string;
    locale: string;
}
export interface SayTtsCapability {
    available: boolean;
    voices: SayVoice[];
    reason?: string;
}
export declare const detectSayTtsCapability: (processLike: Pick<NodeJS.Process, 'platform'>) => Promise<SayTtsCapability>;
