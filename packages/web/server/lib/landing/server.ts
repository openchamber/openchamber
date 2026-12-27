import { sessionReportMetadataSchema } from '../dispatch-results/report.js';
import type { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionIndex } from '../session-index/index.js';
import type { createWorkflowServices } from '../workflows/services.js';
import { createLandingRuntime, type LandingOptions } from './runtime.js';

interface Options extends Pick<LandingOptions, 'dataDir' | 'squads' | 'boardItems' | 'changed' | 'note' | 'post' | 'archiveState' | 'directoryOf' | 'environment'> {
  workflows: Pick<ReturnType<typeof createWorkflowServices>, 'proposeToUser' | 'status' | 'withdraw'>;
  index: () => Pick<SessionIndex, 'entries' | 'leads'>;
  client: () => Pick<ReturnType<typeof createOpenCodeClient>, 'session'>;
  readMetadata: (id: string, options: { directory: string }) => Promise<SessionMetadata | null | undefined>;
}

export const createLandingServer = ({ workflows, index, client, readMetadata, ...options }: Options) => createLandingRuntime({
  ...options,
  approval: { propose: workflows.proposeToUser, status: workflows.status, withdraw: workflows.withdraw },
  leads: () => Array.from(index().leads(), ({ id }) => id),
  sessions: () => index().entries(),
  busy: async () => new Set(Object.keys(await client().session.active({ signal: AbortSignal.timeout(10_000) }))),
  readReport: async ({ id, directory }) => sessionReportMetadataSchema.safeParse(await readMetadata(id, { directory })).data ?? null,
});
