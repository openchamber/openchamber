import type { CommandOptions, CommandResult } from '../command-contracts.js';
interface MountSpec {
    volume: string;
    destination: string;
    readOnly?: boolean;
}
interface FakeNetworkAddresses {
    [network: string]: {
        IPAddress?: string;
        Aliases?: string[];
    };
}
export interface HardenedContainerOptions {
    name: string;
    labels: Record<string, string> | null;
    network: string;
    volumes?: string[];
    toolsVolume?: string | null;
    mounts?: MountSpec[] | null;
    env?: string[] | undefined;
    running?: boolean;
    memoryBytes?: number;
    tmpfs?: string | undefined;
    aliases?: string[];
    extraHosts?: string[];
    image?: string;
}
export type FakeContainerEntry = ReturnType<typeof hardenedContainerEntry>;
type FakeNetworkEntry = ReturnType<typeof internalNetworkEntry> | ReturnType<typeof bridgeNetworkEntry>;
interface FakeVolumeEntry {
    Name: string;
    Labels: Record<string, string> | null;
}
export type FakeResource = ({
    kind: 'container';
    entry: FakeContainerEntry;
} | {
    kind: 'network';
    entry: FakeNetworkEntry;
} | {
    kind: 'volume';
    entry: FakeVolumeEntry;
}) & {
    name: string;
    filled?: boolean;
    token?: string;
};
export interface FakeDockerOptions {
    failAt?: (args: string[]) => boolean;
    timeoutAt?: (args: string[]) => boolean;
    interruptionCode?: string;
    resources?: FakeResource[];
    imagePresent?: boolean;
    imageBytes?: number;
    retiredImages?: {
        name: string;
        bytes: number;
        tags?: string[];
    }[];
    volumeSizes?: Record<string, string>;
    engineName?: string;
    colima?: (args: string[]) => CommandResult | Promise<CommandResult>;
    alterContainer?: (entry: FakeContainerEntry) => FakeContainerEntry;
    serverReady?: boolean;
    gatekeeperReady?: boolean;
    beforeFill?: () => Promise<void>;
    start?: Date;
}
declare const ISOLATED_GATEWAY_OPTION = "com.docker.network.bridge.gateway_mode_ipv4";
export declare function hardenedContainerEntry({ name, labels, network, volumes, toolsVolume, mounts, env, running, memoryBytes, tmpfs, aliases, extraHosts, image, }: HardenedContainerOptions): {
    Id: string;
    Name: string;
    State: {
        Running: boolean;
        Status: string;
    };
    Config: {
        User: string;
        Labels: Record<string, string> | null;
        Env: string[];
        Image: string;
    };
    HostConfig: {
        ReadonlyRootfs: boolean;
        Privileged: boolean;
        CapDrop: string[];
        CapAdd: null;
        SecurityOpt: string[];
        Init: boolean;
        PidsLimit: number;
        Memory: number;
        MemorySwap: number;
        ShmSize: number;
        LogConfig: {
            Type: string;
            Config: {
                compress: string;
                'max-file': string;
                'max-size': string;
            };
        };
        Tmpfs: {
            [x: string]: string;
        };
        Binds: null;
        VolumesFrom: null;
        PidMode: string;
        IpcMode: string;
        UTSMode: string;
        UsernsMode: string;
        CgroupnsMode: string;
        NetworkMode: string;
        Runtime: string;
        Devices: never[];
        PortBindings: {};
        ExtraHosts: string[];
    };
    Mounts: {
        Type: string;
        Name: string;
        Source: string;
        Destination: string;
        RW: boolean;
    }[];
    NetworkSettings: {
        Networks: FakeNetworkAddresses;
    };
};
export declare const internalNetworkEntry: ({ name, labels, options }: {
    name: string;
    labels: Record<string, string> | null;
    options?: Record<string, string>;
}) => {
    Name: string;
    Internal: boolean;
    EnableIPv6: boolean;
    IPAM: {
        Config: ({
            Subnet: string;
            Gateway?: undefined;
        } | {
            Subnet: string;
            Gateway: string;
        })[];
    };
    Options: Record<string, string>;
    Labels: Record<string, string> | null;
};
export declare const bridgeNetworkEntry: ({ name, labels }: {
    name: string;
    labels: Record<string, string> | null;
}) => {
    Name: string;
    Internal: boolean;
    EnableIPv6: boolean;
    IPAM: {
        Config: {
            Subnet: string;
            Gateway: string;
        }[];
    };
    Options: {};
    Labels: Record<string, string> | null;
};
export declare function createFakeDocker({ failAt, timeoutAt, interruptionCode, resources, imagePresent, imageBytes, retiredImages, volumeSizes, engineName, colima, alterContainer, serverReady, gatekeeperReady, beforeFill, start, }?: FakeDockerOptions): {
    runCommand: (file: string, args: string[], options?: CommandOptions) => Promise<CommandResult>;
    wait: (milliseconds?: number) => Promise<void>;
    now: () => Date;
    calls: {
        file: string;
        args: string[];
        options: CommandOptions | undefined;
    }[];
    names: () => string[];
    imagePresent: () => boolean;
    retiredImagePresent: (name: string) => boolean;
    token: (container: string) => string | undefined;
};
export {};
