import type { Request, RequestHandler } from '../shared/http-contracts.js';
import type { ProviderDescriptor } from './provider-contract.js';
import type { RegisteredProvider } from './provider-registry.js';
export declare const requestedInstance: (descriptor: ProviderDescriptor) => (req: Pick<Request, 'query'>) => string;
interface InsecureHttpGateOptions {
    label: string;
    requestInstance: (req: Pick<Request, 'query'>) => string;
    implementation: () => Promise<Pick<RegisteredProvider, 'auth'>>;
}
export declare const insecureHttpGate: ({ label, requestInstance, implementation }: InsecureHttpGateOptions) => RequestHandler;
export {};
