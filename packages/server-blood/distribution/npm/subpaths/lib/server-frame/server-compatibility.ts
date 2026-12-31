import { binding } from '../../native.js';
import { openCodeServerCapabilityState } from '../opencode/server-capabilities.js';
import type { ServerCompatibilityPayload } from '../../../contracts/lib/server-frame/server-compatibility.js';

type CapabilityState = Awaited<ReturnType<typeof openCodeServerCapabilityState>>;
const withBase = binding<(state: CapabilityState) => ServerCompatibilityPayload>('http.capabilities');

type Input = Parameters<typeof openCodeServerCapabilityState>;
export async function serverCompatibility(snapshot: Input[0], readUpstreamSupport?: Input[1]) {
  return withBase(await openCodeServerCapabilityState(snapshot, readUpstreamSupport));
}
