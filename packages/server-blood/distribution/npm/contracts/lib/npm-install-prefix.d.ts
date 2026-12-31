export declare function normalizePathForComparison(filePath: string): string | null;
export declare function getComparablePaths(filePath: string): Set<string>;
export declare function sharesAnyPath(left: Set<string>, right: Set<string>): boolean;
export declare function getNpmGlobalNodeModulesRoot(prefix: string): string;
export declare function getNpmGlobalInstallPrefix(packagePath: string, existsSync?: (candidate: string) => boolean): string | null;
export declare function resolveCustomNpmGlobalPrefix(npmCommand: string, packagePath: string): string | null;
export declare function getNpmPrefixArgs(npmCommand: string, packagePath: string): string[];
export declare function quotePosixShellArg(value: string): string;
