import type { z } from 'zod';
import type { Application, ExpressFactory } from '@openchamber/web/server/lib/shared/http-contracts.js';
import { createAccountConsent, hubConsented, type ConsentState } from '@openchamber/web/server/lib/machine-work/account-consent.js';
import { createAccountMachines, type AccountMachineState } from '@openchamber/web/server/lib/machine-work/account-machines.js';
import { createPairedEnrolments, registerEnrolmentClaimRoute } from '@openchamber/web/server/lib/machine-work/enrolment-claim.js';
import { assertSessionMoveWriteAllowed, createOpenCodeMoveAccess, guardMoveWriteUrl, machineWorkExtension } from '@openchamber/web/server/lib/machine-work/extension.js';
import { IntakeError, prepareCheckout, prepareSchema, registerMachineIntakeRoutes, restoreMoveCheckout, type CheckoutRollback } from '@openchamber/web/server/lib/machine-work/intake.js';
import { createMachineAccess, type MachineAccess } from '@openchamber/web/server/lib/machine-work/machine-access.js';
import { createMoveCoordinator, type MoveMachine } from '@openchamber/web/server/lib/machine-work/move-coordinator.js';
import { createMoveParticipant, guardSessionMoves, movePeerSchema, type MovePeerRequest, type MoveSessionAccess } from '@openchamber/web/server/lib/machine-work/move-participant.js';
import { exportedSchema, newSessionId, readCheckoutState, rewriteExport } from '@openchamber/web/server/lib/machine-work/move-session.js';
import { createMovedSessions, MoveJournalWriteError, type MovedSessions, type MoveJob } from '@openchamber/web/server/lib/machine-work/moved-sessions.js';
import { ProvisionError, provisionWithAccount, type ProvisionProgress } from '@openchamber/web/server/lib/machine-work/provision.js';
import { createProvisionJobs, type ProvisionJob } from '@openchamber/web/server/lib/machine-work/provision-jobs.js';
import { registerHubSecretRoutes, registerMachineSecretRoutes, secretAnswerPurpose } from '@openchamber/web/server/lib/machine-work/secret-answer.js';
import { cloneRequestFor, createProjectSender, listCarryCandidates, type CarryCandidate } from '@openchamber/web/server/lib/machine-work/send-project.js';
import { createMachineWork, type MachineWorkDependencies } from '@openchamber/web/server/lib/machine-work/server.js';

type Same<Left, Right> = (<T>() => T extends Left ? 1 : 2) extends (<T>() => T extends Right ? 1 : 2) ? true : false;
type Known<T> = 0 extends 1 & T ? false : true;
const all = <Checks extends true[]>(...checks: Checks) => checks;

export function consume(app: Application, express: ExpressFactory, machine: MachineWorkDependencies, sessions: MoveSessionAccess, journal: MovedSessions) {
  const work = createMachineWork(machine);
  work.registerRoutes(app, express);
  app.use(work.guardMovedSessions, guardSessionMoves(journal).guard);
  const access: MachineAccess = createMachineAccess({ dataDir: '/data', isServer: true });
  access.registerRoutes(app, express, async () => null);
  registerMachineIntakeRoutes(app, { express, registerProject: async resolve => resolve([]) });
  const participant = createMoveParticipant(journal, sessions);
  const input: MovePeerRequest = movePeerSchema.parse({});
  // @ts-expect-error A move needs one of the known steps.
  void participant('hub', { action: 'other', sessionId: 'x' }, 'hub');
  // @ts-expect-error Rollbacks keep the branch they came from.
  const rollback: CheckoutRollback = { kind: 'checkout', directory: '/x' };
  return { answer: participant('hub', input, 'hub'), rollback, purpose: secretAnswerPurpose('a', 'b'), hub: hubConsented({ authMethod: null }) };
}
export async function values(checkout: z.infer<typeof prepareSchema>, exported: z.infer<typeof exportedSchema>) {
  const prepared = await prepareCheckout(checkout, saved => { if (saved?.kind === 'worktree') saved.createdBranch satisfies string | undefined; }, 'linux');
  const state = await readCheckoutState(prepared.directory);
  const { files } = await listCarryCandidates(prepared.directory);
  const done = await provisionWithAccount({ call: async () => ({ status: 200, body: null }), onProgress(step) { if (step.step === 'syncing') step.waiting satisfies string[]; } });
  const moved = rewriteExport(exported, [[state.checkout, prepared.directory]], newSessionId(), null);
  return { files: files satisfies CarryCandidate[], logins: done.logins, moved, code: new IntakeError('a', 'b').status, failed: new ProvisionError('cancelled', '').code, journal: new MoveJournalWriteError('x') };
}
export const checks = all<[
  Same<Parameters<typeof restoreMoveCheckout>[0], CheckoutRollback>, Same<MoveMachine, { id: string | null; name: string }>,
  Same<ConsentState, 'not-needed' | 'pending' | 'allowed' | 'declined' | 'expired'>, Same<ProvisionJob['state'], 'running' | 'done' | 'failed' | 'cancelled'>,
  Same<MoveJob['phase'], 'locking' | 'staging' | 'commit'>, Same<Extract<ProvisionProgress, { step: 'synced' }>['held'], number>,
  Same<AccountMachineState, 'connected' | 'connecting' | 'not-connected' | 'offline' | 'needs-keys' | 'failed' | 'removed' | 'no-route' | 'not-a-server'>,
  Known<Parameters<typeof createAccountMachines>[0]['hub']>, Known<ReturnType<ReturnType<typeof createAccountMachines>['list']>>, Known<Parameters<typeof createPairedEnrolments>[0]>,
  Known<ReturnType<Parameters<typeof createPairedEnrolments>[0]['keys']>>, Known<Parameters<typeof registerEnrolmentClaimRoute>[1]>, Known<Parameters<typeof createMoveCoordinator>[0]['requestNode']>,
  Known<ReturnType<typeof createMoveCoordinator>['move']>, Known<Parameters<typeof createOpenCodeMoveAccess>[0]['queue']>, Known<Parameters<typeof registerHubSecretRoutes>[2]['hubOf']>,
  Known<Parameters<typeof registerMachineSecretRoutes>[2]['secrets']['answerSecret']>, Known<ReturnType<typeof cloneRequestFor>>, Known<ReturnType<typeof createProjectSender>['send']>,
  Known<ReturnType<ReturnType<typeof machineWorkExtension>>>, Known<ReturnType<typeof createProvisionJobs>['get']>, Known<ReturnType<typeof createAccountConsent>['guard']>,
  Known<ReturnType<typeof createMovedSessions>['jobs']>, Same<Parameters<typeof assertSessionMoveWriteAllowed>, [pathname: string, method?: string]>, Known<ReturnType<typeof guardMoveWriteUrl<string>>>,
]>(true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true);
