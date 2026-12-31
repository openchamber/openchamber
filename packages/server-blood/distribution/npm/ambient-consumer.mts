import type { Gitlab } from '@gitbeaker/rest';
import type { DateTime } from 'luxon';
import type { SpeechTranscriptionParams } from 'openai';
import type { ControlClient } from '@openchamber/web/server/lib/openchamber-control/opencode-client.js';
import type { OpenCode, OpenCodeClient } from '@openchamber/web/server/lib/small-model/opencode-client.js';
import type { ResolvedChangeRequestSource } from '@openchamber/web/server/lib/source-control/provider-contract.js';
import type { TrackerRegistry } from '@openchamber/web/server/lib/trackers/tracker-contract.js';
import type { RegistrationVerification } from '@openchamber/web/server/lib/ui-auth/webauthn.js';
import type { Express } from '@openchamber/web/server/lib/shared/express.js';

export const register = (app: Express) => app.get('/ready', (req, res) => res.send(req.path));
export const generate = (client: OpenCodeClient, options: OpenCode.RequestOptions) =>
  client.experimental.generate.text({ prompt: 'hello', model: { id: 1, providerID: 2 } }, options);
export const reply = (client: ControlClient, signal: AbortSignal) =>
  client.session.form.reply({ sessionID: 's', formID: 'f', answer: { nested: { ok: true } } }, { signal });
export const loadTracker = async (registry: TrackerRegistry) =>
  (await registry.implementation('linear'))?.auth.status();
export const project = (client: Gitlab) => client.Projects.show(1);
export const parseDate = (time: typeof DateTime) => time.fromISO('2026-01-01', { zone: 'UTC' }).toMillis();
export const credential = (result: RegistrationVerification) =>
  result.verified ? result.registrationInfo.credential.id : null;

type Assert<T extends true> = T;
type Equal<A, B> = [A, B] extends [B, A] ? (0 extends 1 & A ? false : true) : false;
export type Classification = Assert<Equal<ResolvedChangeRequestSource['classification'], 'same-repository' | 'contributor-fork'>>;
export type SpeechModel = Assert<Equal<SpeechTranscriptionParams['model'], unknown>>;
