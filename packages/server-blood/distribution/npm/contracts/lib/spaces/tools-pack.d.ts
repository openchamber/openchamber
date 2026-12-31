import type { RunCommand } from './command-contracts.js';
export declare function packLocalTools({ runCommand, bunPath, checkoutRoot, outputDirectory }: {
    runCommand: RunCommand;
    bunPath?: string;
    checkoutRoot?: string | null;
    outputDirectory: string;
}): Promise<{
    webTarballPath: string;
    sdkTarballPath: string;
}>;
