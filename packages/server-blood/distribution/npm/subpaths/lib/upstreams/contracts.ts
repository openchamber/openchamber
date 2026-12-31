/// <reference types="node" preserve="true" />
import type http from 'node:http';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import type { Readable } from 'node:stream';

export interface UpstreamStreamRequest {
  method: string;
  path: string;
  headers: OutgoingHttpHeaders;
  body: Readable | Buffer | null;
  signal?: AbortSignal;
}

export interface UpstreamStreamAnswer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Readable;
}

export interface UpstreamRequester {
  request(id: string, request: UpstreamStreamRequest): Promise<UpstreamStreamAnswer>;
  hostFor(id: string): string;
  close(): void;
}

export interface UpstreamFailure {
  status: number;
  code: string;
  message: string;
}

export interface UpstreamConnections {
  agentFor(id: string): http.Agent;
  hostFor(id: string): string;
  close(): void;
}

export interface UpstreamAuth {
  headersFor(id: string): Promise<OutgoingHttpHeaders>;
  accepts?(id: string, credential: OutgoingHttpHeaders): Promise<boolean>;
  renew(id: string): Promise<OutgoingHttpHeaders>;
  close(): void;
}

export interface UpstreamPolicy {
  logTag: string;
  name(id: string): string;
  isKnown(id: string): Promise<boolean>;
  eventStreamGuard?: (path: string) => (() => boolean) | undefined;
  notFound: UpstreamFailure;
  describeFailure<Failure>(error: Failure): UpstreamFailure;
  isStaleStream<Failure>(error: Failure): boolean;
  errors: {
    notFound(id: string): Error;
    bodyConsumed(): Error;
    redirected(): Error;
    renewedRefused(): Error;
    timedOut(): Error;
    tooLarge?(): Error;
  };
  sessionExpired: UpstreamFailure;
}
