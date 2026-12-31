import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/object-guards.js';
import { CLIENT_POLICY_REFUSAL, isDeviceClientKind } from './client-policy.js';
import type * as Hub from '../../../contracts/lib/client-auth/hub-clients.js';

export const HUB_CLIENT_KIND = 'hub';
export const isPersonAccountDeviceKind = (kind: string | null) => kind !== null && isDeviceClientKind(kind);
export const isClientKindAllowed = binding<typeof Hub.isClientKindAllowed>('account.hubAllowed');
export const hubServerIdOf = binding<typeof Hub.hubServerIdOf>('account.hubId');
export const hubStandingOf = binding<typeof Hub.hubStandingOf>('account.hubStanding');
export const resolveClientDedupeKey = binding<typeof Hub.resolveClientDedupeKey>('account.dedupe');
const resolve = binding<(body: unknown, refuses: (kind: string) => boolean, refusal: typeof CLIENT_POLICY_REFUSAL,
  text: typeof asNonEmptyString) => Hub.ClientCreation>('account.createClient');
export const resolveClientCreation: typeof Hub.resolveClientCreation = (body, refuses) =>
  resolve(body, refuses, CLIENT_POLICY_REFUSAL, asNonEmptyString);
