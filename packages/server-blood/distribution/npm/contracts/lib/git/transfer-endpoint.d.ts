import type { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
export declare const capture: (match: RegExpMatchArray, index: number) => string;
export type EndpointRules = {
    httpsName?: boolean;
    confirmedHttp?: readonly string[];
};
export declare const isSafeTransferEndpoint: (value: string, providers?: typeof sourceControlProviderDescriptors | null, { httpsName, confirmedHttp }?: EndpointRules) => boolean;
