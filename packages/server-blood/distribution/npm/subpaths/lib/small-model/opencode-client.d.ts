import type { OpenCode as PublishedOpenCode } from '@opencode/client/promise';

export * from '@opencode/client/promise';
export type OpenCodeClient = import('./contracts.js').SmallModelClient;
export declare const OpenCode: Omit<typeof PublishedOpenCode, 'make'> & {
  make: (options: PublishedOpenCode.ClientOptions) => OpenCodeClient;
};
export declare namespace OpenCode {
  type ClientOptions = PublishedOpenCode.ClientOptions;
  type RequestOptions = PublishedOpenCode.RequestOptions;
}
