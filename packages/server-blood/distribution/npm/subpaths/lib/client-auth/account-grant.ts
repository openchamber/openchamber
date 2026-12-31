import { connectProofSchema } from '@openchamber/account-core';
import { binding } from '../../native.js';
import type { createAccountGrantRedeemer as Factory, AccountGrantRedemptionInput, VerifyAccountGrantResult } from '../../../contracts/lib/client-auth/account-grant.js';
export type { AccountGrantRedemptionInput } from '../../../contracts/lib/client-auth/account-grant.js';
import type { ClientInput } from '../../../contracts/lib/client-auth/contracts.js';

type Refusal = Exclude<Awaited<ReturnType<ReturnType<typeof Factory>>>, { status: 'ok' }>;
type Policy = (() => boolean) | undefined;
const request = binding<(input: AccountGrantRedemptionInput, refuses: ((kind: string) => boolean) | undefined, policy: Policy) =>
  Refusal | { status: 'verify'; dedupeKey: string | null }>('account.grantRequest');
const verified = binding<(input: AccountGrantRedemptionInput, answer: VerifyAccountGrantResult, policy: Policy, key: string | null) =>
  Refusal | { status: 'create'; input: ClientInput }>('account.grantVerified');

export const createAccountGrantRedeemer: typeof Factory = ({ createClient, verifyAccountGrant, refusesClientKind, accountHubsAllowed }) =>
  async input => {
    const plan = request(input, refusesClientKind, accountHubsAllowed);
    if (plan.status !== 'verify') return plan;
    if (!verifyAccountGrant) return { status: 'not_signed_in' };
    const proof = connectProofSchema.safeParse(input.proof);
    const answer = await verifyAccountGrant(String(input.grant), proof.success ? proof.data : null)
      .catch((): VerifyAccountGrantResult => ({ status: 'unreachable' }));
    const next = verified(input, answer, accountHubsAllowed, plan.dedupeKey);
    if (next.status !== 'create') return next;
    return { status: 'ok', created: await createClient(next.input) };
  };
