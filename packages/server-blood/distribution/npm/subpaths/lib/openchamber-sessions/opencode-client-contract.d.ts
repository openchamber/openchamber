import type { OpenCode, OpenCodeClient, SessionGetInput, SessionInfo, SessionUpdateInput } from '@opencode/client';

export interface SessionRequestOptions extends Omit<OpenCode.RequestOptions, 'signal'> {
  signal?: AbortSignal | undefined;
}

type ExperimentalSession = OpenCodeClient['experimental']['session'];
// Input types: side needs @opencode/client 2.7.0, and the rpc generics never match between two installed copies. Only rpc.call is used.
type AcceptedRpc = Pick<OpenCodeClient['rpc'], 'call'>;
type AcceptedExperimentalSession = Omit<ExperimentalSession, 'side'> & Partial<Pick<ExperimentalSession, 'side'>>;

export interface AcceptedOpenCodeClient extends Omit<OpenCodeClient, 'experimental' | 'rpc'> {
  rpc: AcceptedRpc;
  experimental: Omit<OpenCodeClient['experimental'], 'session'> & { session: AcceptedExperimentalSession };
}

export interface SessionClient extends Omit<OpenCodeClient, 'session' | 'experimental' | 'rpc'> {
  rpc: AcceptedRpc;
  session: Omit<OpenCodeClient['session'], 'get' | 'update'> & {
    get(input: SessionGetInput, options?: SessionRequestOptions): Promise<SessionInfo>;
    update(input: Omit<SessionUpdateInput, 'metadata'> & { metadata?: object | undefined }, options?: SessionRequestOptions): Promise<void>;
  };
  experimental: Omit<OpenCodeClient['experimental'], 'session'> & {
    session: Omit<AcceptedExperimentalSession, 'import'> & {
      import(input: { info: object; messages: unknown; location?: { readonly directory: string } | null | undefined }, options?: SessionRequestOptions): Promise<SessionInfo>;
    };
  };
}
