import { areRemoteMachineFilesBlocked } from './lib/enterprise-mode.js';
import { isRecord } from './lib/shared/object-guards.js';
import type { JsonValue } from './lib/event-stream/contracts.js';
import type { ControlInput } from './lib/openchamber-control/contracts.js';

export function squadArtifactRefusal(action: JsonValue | undefined, input: JsonValue | ControlInput | undefined) {
  if (action !== 'lead.poolDetails' || !isRecord(input) || !('artifactId' in input) || !areRemoteMachineFilesBlocked()) return null;
  return { status: 403, code: 'enterprise_mode', message: 'The administrator turned off sharing squad attachments between machines.' };
}
