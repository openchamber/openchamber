import { binding } from '../../native.js';
import type { createSettingsNormalizationRuntime as Create } from '../../../contracts/lib/settings/settings-normalization-runtime.js';
export type * from '../../../contracts/lib/settings/settings-normalization-runtime.js';

type Dependencies = Parameters<typeof Create>[0];
const create = binding<(dependencies: Dependencies) => ReturnType<typeof Create>>('settings.normalization');
const literalPaths = { of: (path: string) => path, refresh: async () => {} };

export const createSettingsNormalizationRuntime: typeof Create = dependencies =>
  create({ ...dependencies, canonicalPaths: dependencies.canonicalPaths ?? literalPaths });
