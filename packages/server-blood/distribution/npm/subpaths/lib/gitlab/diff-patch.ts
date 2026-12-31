import { binding } from '../../native.js';
import type { JsonObject } from '../shared/json-values.js';

export const gitPatchForDiff = binding<(file: JsonObject) => string>('git.labPatch');
