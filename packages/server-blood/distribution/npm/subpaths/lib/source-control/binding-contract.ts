import {
  isSafeRepositoryEndpoint, parseBindingResponse, resolveBindingReadiness,
} from '@openchamber/ui/browser/src/api/source-control-binding.ts';
import { binding } from '../../native.js';
export type * from '../../../contracts/lib/source-control/binding-contract.js';
export { isSafeRepositoryEndpoint, parseBindingResponse, resolveBindingReadiness };
type Api = typeof import('../../../contracts/lib/source-control/binding-contract.js');
export const bindingSummary = binding<Api['bindingSummary']>('forges.bindingSummary');
const parse = binding<{
  (value: Parameters<Api['parseBinding']>[0], store: false, validate: typeof parseBindingResponse): ReturnType<Api['parseBinding']>;
  (value: Parameters<Api['parseBindingStore']>[0], store: true, validate: typeof parseBindingResponse): ReturnType<Api['parseBindingStore']>;
}>('forges.bindingParse');
export const parseBinding: Api['parseBinding'] = value => parse(value, false, parseBindingResponse);
export const parseBindingStore: Api['parseBindingStore'] = value => parse(value, true, parseBindingResponse);
