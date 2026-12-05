import type http from 'node:http';
import type { OutgoingHttpHeaders } from 'node:http';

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
  renew(id: string): Promise<OutgoingHttpHeaders>;
  close(): void;
}

export interface UpstreamPolicy {
  logTag: string;
  name(id: string): string;
  isKnown(id: string): Promise<boolean>;
  notFound: UpstreamFailure;
  describeFailure<Failure>(error: Failure): UpstreamFailure;
  isStaleStream<Failure>(error: Failure): boolean;
  errors: {
    notFound(id: string): Error;
    bodyConsumed(): Error;
    redirected(): Error;
    renewedRefused(): Error;
    timedOut(): Error;
  };
  sessionExpired: UpstreamFailure;
}
