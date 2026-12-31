import fsPromises from 'node:fs/promises';
export declare const SCREENSHOT_DIRECTORY: string;
export declare const screenshotSlug: (label: ScreenshotRequest['label']) => string;
export interface ScreenshotRequest {
    directory: unknown;
    base64: unknown;
    mime?: unknown;
    label?: unknown;
    machineSessionDirectory?: string | undefined;
    now?: Date;
    fs?: Pick<typeof fsPromises, 'mkdir' | 'writeFile'>;
}
export declare const writeScreenshot: ({ directory, base64, mime, label, machineSessionDirectory, now, fs, }: ScreenshotRequest) => Promise<{
    path: string;
    absolutePath: string;
}>;
export declare const capturedScreenshotPaths: (text: string) => string[];
