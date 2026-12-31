import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/opencode-resolution-runtime.js';
export type * from '../../../contracts/lib/opencode/opencode-resolution-runtime.js';

type Snapshot = Awaited<ReturnType<ReturnType<typeof API.createOpenCodeResolutionRuntime>['getOpenCodeResolutionSnapshot']>>;
const snapshot = binding<(api: API.OpenCodeResolutionDependencies, configured: unknown, detected: string | null,
  source: ReturnType<API.OpenCodeResolutionDependencies['getResolvedState']>['resolvedOpencodeBinarySource']) => Snapshot>('core.serverResolution');
export const createOpenCodeResolutionRuntime: typeof API.createOpenCodeResolutionRuntime = api => ({
  async getOpenCodeResolutionSnapshot(settings) {
    const configured = settings?.opencodeBinary;
    const previous = api.getResolvedState().resolvedOpencodeBinarySource;
    const detected = api.resolveOpencodeCliPath();
    const source = api.getResolvedState().resolvedOpencodeBinarySource;
    api.setResolvedOpencodeBinarySource(previous);
    await api.applyOpencodeBinaryFromSettings();
    api.ensureOpencodeCliEnv();
    return snapshot(api, configured, detected, source);
  },
});
