import type { DockerContainerSettings, DockerNetwork, DockerVolume } from './places/docker-wire.js';
export interface HardeningViolation {
    check: string;
    message: string;
}
interface NetworkCreate {
    network: string;
    labelArguments: string[];
}
interface OneShotRun {
    containerName: string;
    labelArguments: string[];
    toolsVolume: string;
    image: string;
}
export declare const HOST_NAME = "host.docker.internal";
export declare function requireMemoryBytes(value: number | undefined): number;
export declare function buildSpaceNetworkArgs({ network, labelArguments }: NetworkCreate): string[];
export declare function buildGatekeeperNetworkArgs({ network, labelArguments }: NetworkCreate): string[];
export declare function buildGatekeeperCreateArgs({ containerName, labelArguments, network, image }: {
    containerName: string;
    labelArguments: string[];
    network: string;
    image: string;
}): string[];
export declare function buildSpaceCreateArgs({ spaceId, containerName, labelArguments, network, workVolume, homeVolume, toolsVolume, memoryBytes, image, startConfig }: {
    spaceId: string;
    containerName: string;
    labelArguments: string[];
    network: string;
    workVolume: string;
    homeVolume: string;
    toolsVolume: string;
    memoryBytes: number | undefined;
    image: string;
    startConfig?: string | null;
}): string[];
export declare function buildVolumeOwnershipRunArgs({ spaceId, containerName, labelArguments, workVolume, homeVolume, image }: {
    spaceId: string;
    containerName: string;
    labelArguments: string[];
    workVolume: string;
    homeVolume: string;
    image: string;
}): string[];
export declare function buildToolsFillRunArgs({ containerName, labelArguments, toolsVolume, image }: OneShotRun): string[];
export declare const TOOLS_MARKER_MISSING_EXIT_CODE = 42;
export declare function buildToolsCheckRunArgs({ containerName, labelArguments, toolsVolume, image }: OneShotRun): string[];
export declare function findHardeningViolations({ spaceId, owner, container, network, toolsVolume }: {
    spaceId: string;
    owner: string;
    container: DockerContainerSettings | null | undefined;
    network: DockerNetwork | null | undefined;
    toolsVolume: DockerVolume | null | undefined;
}): HardeningViolation[];
export declare function findGatekeeperHardeningViolations({ spaceId, owner, container, outerNetwork }: {
    spaceId: string;
    owner: string;
    container: DockerContainerSettings | null | undefined;
    outerNetwork: DockerNetwork | null | undefined;
}): {
    check: string;
    message: string;
}[];
export {};
