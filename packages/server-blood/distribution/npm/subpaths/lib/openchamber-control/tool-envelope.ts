import { binding } from '../../native.js';
import type { readToolEnvelope as Read } from '../../../contracts/lib/openchamber-control/tool-envelope.js';

export const readToolEnvelope = binding<typeof Read>('core.toolEnvelope');
