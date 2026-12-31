import type { ToolsFile } from './tools-filler.js';
export declare const TOOLS_STAGING_PATH = "/tmp/openchamber-fill";
export declare function readHostToolVersions(packageJsonUrl?: string): {
    webVersion: unknown;
    openCodeVersion: unknown;
};
export declare function createRegistryToolsSource({ webVersion, openCodeVersion, revision }: {
    webVersion: unknown;
    openCodeVersion: unknown;
    revision?: string;
}): {
    kind: string;
    description: string;
    canonical: {
        kind: string;
        packages: {
            '@opencode/cli': unknown;
            '@opencode/plugin': unknown;
            bun: "1.4.4";
            pnpm: "12.11.2";
            '@openchamber/web': unknown;
        };
        revision: string;
    };
    packageJson: string;
    files: ToolsFile[];
};
export declare function createPackedToolsSource({ webTarballPath, sdkTarballPath, openCodeVersion, revision }: {
    webTarballPath: string;
    sdkTarballPath: string;
    openCodeVersion: unknown;
    revision?: string;
}): {
    kind: string;
    description: string;
    canonical: {
        kind: string;
        tarballs: {
            name: string;
            sha256: string;
        }[];
        packages: {
            '@opencode/cli': unknown;
            '@opencode/plugin': unknown;
            bun: "1.4.4";
            pnpm: "12.11.2";
        };
        revision: string;
    };
    packageJson: string;
    files: {
        name: string;
        bytes: NonSharedBuffer;
    }[];
};
export type ToolsSource = ReturnType<typeof createRegistryToolsSource> | ReturnType<typeof createPackedToolsSource>;
export declare function requireToolsSource(source: ToolsSource): ToolsSource;
export declare function toolsContentKey(source: ToolsSource, image: string): string;
