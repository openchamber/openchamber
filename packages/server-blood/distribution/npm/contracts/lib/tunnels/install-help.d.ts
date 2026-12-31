export declare function getTunnelDependencyInstallInfo(provider: string, platform?: NodeJS.Platform): {
    dependency: string;
    installCommand: string;
    installUrl: string;
    platform: "darwin" | "linux" | "win32";
    message: string;
};
