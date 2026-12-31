export type SnippetScope = 'global' | 'project';
export interface Snippet {
    name: string;
    content: string;
    aliases: string[];
    description: string | undefined;
    filePath: string;
    source: SnippetScope;
}
export interface SnippetConfig {
    content?: string | null;
    aliases?: unknown[];
    description?: string | undefined;
}
export interface SnippetUpdates extends SnippetConfig {
    name?: unknown;
    scope?: unknown;
}
export declare function listSnippets(workingDirectory?: string | null): Snippet[];
export declare function createGlobalSnippetFiles(configDir: string): {
    files: () => Map<string, {
        path: string;
        fingerprint: string;
        duplicate: boolean;
    }>;
    subscribeChanges(listener: (user: boolean) => void): () => void;
    importFile(file: string, mutate: (current: Buffer | null) => Buffer | null | undefined): "duplicate" | "unchanged" | "written";
};
export declare function getSnippet(name: string, workingDirectory?: string | null): Snippet | null;
export declare function createSnippet(name: string, config: SnippetConfig | null | undefined, workingDirectory?: string | null, scope?: string): Snippet | null;
export declare function updateSnippet(name: string, updates: SnippetUpdates | null | undefined, workingDirectory?: string | null): Snippet | null;
export declare function deleteSnippet(name: string, workingDirectory?: string | null): void;
export declare function expandSnippets(text: string | null | undefined, workingDirectory?: string | null): string;
export declare function previewSnippet(content: string | null | undefined, workingDirectory?: string | null): string;
