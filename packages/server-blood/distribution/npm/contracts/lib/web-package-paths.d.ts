interface WebPackagePaths {
    root: string;
    packageJson: string;
    dist: string;
    cliEntry: string;
    serverEntry: string;
}
export declare function getWebPackagePaths(moduleUrl?: string | URL): Readonly<WebPackagePaths>;
export declare const webPackagePaths: Readonly<WebPackagePaths>;
export declare function findWebCheckoutRoot(webRoot?: string): string | null;
export {};
