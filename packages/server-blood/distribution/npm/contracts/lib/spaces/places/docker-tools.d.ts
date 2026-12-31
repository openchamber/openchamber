import type { ToolsSource } from '../tools.js';
import type { DockerEngine, DockerRemovalFailure } from './docker-engine.js';
export interface DockerToolsOptions {
    engine: DockerEngine;
    owner: string;
    toolsSource: ToolsSource;
    image: string;
    now: () => Date;
    wait: (milliseconds: number) => Promise<void>;
}
export declare function createDockerTools({ engine, owner, toolsSource, image, now, wait }: DockerToolsOptions): {
    ensure: ({ onFill }?: {
        onFill?: () => void;
    }) => Promise<string>;
    prune: () => Promise<void>;
    removeIfUnlabelled: (name: string) => Promise<DockerRemovalFailure[]>;
    listOurs: () => Promise<{
        current: string;
        volumes: string[];
        oneShots: string[];
    }>;
};
