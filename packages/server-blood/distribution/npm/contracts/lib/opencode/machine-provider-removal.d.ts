export declare function removeMachineProvider(id: string, directory: string | null, removeConfig: () => boolean, configPaths: () => Promise<Set<string | null | undefined>>): Promise<{
    status: number;
    error: string;
} | null>;
