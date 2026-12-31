import { binding } from '../../native.js';
import type { isGeneratedArtifact as Generated } from '../../../contracts/lib/walkthrough/generated.js';

export const isGeneratedArtifact = binding<typeof Generated>('walkthrough.generated');
