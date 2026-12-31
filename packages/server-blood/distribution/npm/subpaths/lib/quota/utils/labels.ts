import { binding } from '../../../native.js';
import type * as Labels from '../../../../contracts/lib/quota/utils/labels.js';
export const lowerCaseLabel = binding<typeof Labels.lowerCaseLabel>('quota.label');
