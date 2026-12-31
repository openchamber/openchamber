import type { PreviewListeners } from './preview-listeners.js';
export declare const previewDomainOf: (input: string | undefined) => URL | null;
export declare function createDomainPreviews(listeners: PreviewListeners, readDomain: () => Promise<string | undefined>): {
    open(machine: string, port: number, hubHostname: string): Promise<string | null>;
    close(): void;
};
