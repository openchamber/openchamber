export declare function projectProviderEndpoint(directory: string, providerId: string, url: string): Promise<{
    key: string;
    matches: () => boolean;
    confirm: () => void;
} | null>;
