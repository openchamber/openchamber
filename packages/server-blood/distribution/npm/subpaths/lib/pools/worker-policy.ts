import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/pools/worker-policy.js';

export const workerActions = ['squad.status', 'squad.result', 'squad.knowledge', 'squad.message', 'squad.messages'];
export const workerTools = ['openchamber', 'openchamber_report'];
export const workerGuidance = 'Use the supplied inputs. Do not look up tools, poll or read other sessions. Only for missing data call tools.openchamber({action,parameters:{squad}}) in execute or openchamber directly. Your claim identifies the squad. The owner arranges review in manual squads, otherwise the coordinator does. Never delegate or ask the user. Report directly with openchamber_report.';
export const workerLink: typeof API.workerLink = metadata => {
  const link = metadata?.openchamber;
  return isRecord(link) && link.kind === 'workflow-agent' && asNonEmptyString(link.poolId) ? link : null;
};
type Rules = ReturnType<typeof API.workerPermissions>;
const restrictions = binding<(execute: boolean, api: boolean) => Rules>('pools.restrictions');
const apply = binding<(current: Rules, old: Rules[], next: Rules, equal: typeof isDeepStrictEqual) => Rules>('pools.permissions');
const current = restrictions(false, true);
const previous = [restrictions(true, false), restrictions(false, false)];
export const workerPermissions: typeof API.workerPermissions = rows => apply(rows, previous, current, isDeepStrictEqual);
