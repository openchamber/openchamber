import { binding } from '../../../native.js';
import { normalize } from '../../../quota-reader.js';
import { toNumber, asNonEmptyString } from '../utils/index.js';
import type * as Api from '../../../../contracts/lib/quota/providers/zhipuai-windows.js';

export const hasPayloadFields: typeof Api.hasPayloadFields = value => value != null;
export const hasDataFields: typeof Api.hasDataFields = value => value != null;
export const isLimitArray: typeof Api.isLimitArray = value => Array.isArray(value);
export { isNumber } from '../../shared/object-guards.js';
export const isCreditLimit = binding<typeof Api.isCreditLimit>('quota.credit');
type Limit = Parameters<typeof Api.creditAmounts>[0];
const time = binding<(value: Parameters<typeof Api.isTimeLimit>[0], time: boolean) => value is Limit>('quota.credit');
export const isTimeLimit: typeof Api.isTimeLimit = value => time(value, true);
export const envelopeError = binding<typeof Api.envelopeError>('quota.envelope');
const amounts = binding<{
  (limit: Limit, number: typeof toNumber, label: false): ReturnType<typeof Api.creditAmounts>;
  (limit: Limit, number: typeof toNumber, label: true): string | null;
}>('quota.amounts');
export const formatCreditValueLabel: typeof Api.formatCreditValueLabel = limit => amounts(limit, toNumber, true);
export const creditAmounts: typeof Api.creditAmounts = limit => amounts(limit, toNumber, false);
export function planLabelFrom(payload: Api.QuotaEnvelope | null) {
  return hasDataFields(payload?.data) ? asNonEmptyString(payload.data.level) : null;
}
export function usageWindowsFrom(payload: Api.QuotaEnvelope | null) {
  const body = JSON.stringify({ data: payload?.data });
  return normalize('zhipuai-coding-plan', 'Zhipu AI Coding Plan', { status: 200, body }).usage?.windows ?? {};
}
