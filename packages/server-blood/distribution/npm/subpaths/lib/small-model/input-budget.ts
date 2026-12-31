import { binding } from '../../native.js';
import type * as Budget from '../../../contracts/lib/small-model/input-budget.js';

export const getModelInputCharBudget = binding<typeof Budget.getModelInputCharBudget>('small.budget');
export const getModelInputTokenCap = binding<typeof Budget.getModelInputTokenCap>('small.cap');
export const estimateTokens = binding<typeof Budget.estimateTokens>('small.estimate');
export const fittingChars = binding<typeof Budget.fittingChars>('small.fit');
export const buildSchemaInstruction = binding<typeof Budget.buildSchemaInstruction>('small.schema');
export const isProviderFailure: typeof Budget.isProviderFailure = binding('small.failure');
export const isInputOverflow: typeof Budget.isInputOverflow = binding('small.overflow');
