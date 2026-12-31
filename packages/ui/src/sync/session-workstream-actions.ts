import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { withSessionWorkstream } from '@/lib/workstreams';
import { patchSessionMetadata } from './session-actions';

export async function setSessionWorkstream(
  sessionId: string,
  directory: string | null | undefined,
  workstreamId: string | null,
): Promise<Session | null> {
  const runtimeKeyAtClick = getRuntimeKey();
  try {
    return await patchSessionMetadata(sessionId, directory, (metadata) => withSessionWorkstream(metadata, workstreamId), runtimeKeyAtClick);
  } catch (error) {
    if (runtimeKeyAtClick !== undefined && getRuntimeKey() !== runtimeKeyAtClick) return null;
    throw error;
  }
}
