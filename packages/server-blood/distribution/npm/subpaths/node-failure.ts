import { failureCode, NodeError, shortText } from './lib/nodes/errors.js';
import type { NodeRoute } from './lib/nodes/registry.js';
import type { UpstreamFailure } from './lib/upstreams/contracts.js';

const statuses = new Map([
  ['enterprise_mode', 403], ['node_not_found', 404], ['node_request_body_consumed', 500], ['node_unreachable', 503],
]);
export function describeNodeFailure<Failure>(error: Failure): UpstreamFailure {
  const code = failureCode(error);
  if (!(error instanceof NodeError) || code === null) return { status: 502, code: 'node_unreachable', message: 'The machine could not be reached.' };
  return { status: statuses.get(code) ?? 502, code, message: shortText(error.message) };
}
export const publicKind = (kind: NodeRoute['kind']) => kind === 'forward' ? 'ssh' : kind;
