import { binding } from '../../native.js';
import { matches } from '../../forge-write.js';
export type * from '../../../contracts/lib/gitlab/change-request-writes.js';
type Api = typeof import('../../../contracts/lib/gitlab/change-request-writes.js');
type Base = Api['changeRequestBaseEntry'];
type Rebase = Api['changeRequestRebaseEntry'];
type Normal = ReturnType<Base>['normalize'];
const normalize = binding<<T>(key: string, ...args: [...Parameters<Normal>, ...Parameters<Base>]) => T>('forges.normalizeWrite');
export const changeRequestBaseEntry: Base = (text, invalid) => ({
  kind: 'change-request-base',
  normalize: (input, context) => normalize<ReturnType<Normal>>('base', input, context, text, invalid),
  perform: (service, data, { providerTarget, target }) => service.setChangeRequestBase({
    base: data.base, providerTarget, targetProject: target.project, expectedTarget: target,
  }),
  reconcile: (service, resolved, data) => service.reconcileChangeRequestBase(resolved.providerTarget, data.base),
});
export const changeRequestRebaseEntry: Rebase = (text, invalid) => ({
  kind: 'change-request-rebase',
  normalize: (input, context) => normalize<ReturnType<ReturnType<Rebase>['normalize']>>('expectedHeadSha', input, context, text, invalid),
  perform(service, data, { target, providerTarget }) {
    matches(target.headSha, data.expectedHeadSha, 'rebase');
    return service.rebaseChangeRequest({ providerTarget });
  },
  reconcile: (service, resolved) => service.reconcileRebaseMutation(resolved.providerTarget),
});
export const changeRequestWriteEntries: Api['changeRequestWriteEntries'] = (text, invalid) => ({
  '/pr/base': changeRequestBaseEntry(text, invalid),
  '/pr/rebase': changeRequestRebaseEntry(text, invalid),
});
