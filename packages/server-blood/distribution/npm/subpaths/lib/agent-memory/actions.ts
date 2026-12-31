import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { MemoryScope, MemoryTarget, MemoryWriteInput, MemoryEntry, MemoryDocument } from './contracts.js';
import type { AgentMemoryRuntime } from './runtime.js';
import type { createAgentMemoryActions as Create, MemorySaveResult, MemoryListResult, MemorySummary } from '../../../contracts/lib/agent-memory/actions.js';
export type * from '../../../contracts/lib/agent-memory/actions.js';

type Execute = ReturnType<typeof Create>['execute'];
type Fail = Parameters<typeof Create>[0]['createError'];
type Request = { scope: MemoryScope | 'both'; title: string; memoryId: string; fields: MemoryWriteInput };
type Both = Awaited<ReturnType<AgentMemoryRuntime['readAll']>>;
const parse = binding<(fail: Fail, action: string, value: Parameters<Execute>[1], write: boolean) => Request>('core.memoryAction');
const result = binding<(fail: Fail, action: string, request: Request, data: MemoryDocument | Both) =>
  MemoryListResult | { memory: MemorySummary & { body: string } }>('core.memoryResult');
const saved = binding<(data: { entry: MemoryEntry; replaced: boolean; related?: MemoryEntry[] | undefined },
  scope: MemoryScope) => MemorySaveResult>('core.memorySaved');
export const createAgentMemoryActions: typeof Create = ({
  agentMemoryRuntime: runtime, createError, onMemoryChanged, resolveProjectId, isAgentMemoryEnabled,
}) => {
  const notify = (target: MemoryTarget) => {
    try { onMemoryChanged?.({ ...target }); } catch { return; }
  };
  const execute: Execute = async (action, value = {}, directory, sessionId) => {
    if (isAgentMemoryEnabled && !await Promise.resolve().then(isAgentMemoryEnabled).catch(() => false)) {
      throw createError('Agent memory is switched off in OpenChamber settings', 403);
    }
    const request = parse(createError, action, value, false);
    const path = asNonEmptyString(directory);
    const projectId = request.scope !== 'global' && path ? await resolveProjectId(path) : null;
    if (request.scope === 'both') return result(createError, action, request, await runtime.readAll(projectId));
    if (request.scope === 'project' && !projectId) throw createError('Project memory needs a session directory, and this session has none', 400);
    const target: MemoryTarget = projectId ? { scope: 'project', projectId } : { scope: 'global' };
    if (action === 'memory.list' || action === 'memory.read') return result(createError, action, request, await runtime.read(target));
    const { memoryId, fields } = parse(createError, action, value, true);
    const context = sessionId ? { sessionId } : undefined;
    const missing = () => createError('No memory has that id in this scope', 404);
    if (action === 'memory.delete') {
      if (!(await runtime.remove(target, memoryId, context)).deleted) throw missing();
      notify(target);
      return { deleted: true, memoryId };
    }
    if (memoryId) {
      const updated = await runtime.update(target, memoryId, fields, context);
      if (!updated) throw missing();
      notify(target);
      return saved({ entry: updated.entry, replaced: true }, target.scope);
    }
    runtime.assertDreamMayCreate(sessionId);
    const created = await runtime.create(target, fields);
    notify(target);
    return saved(created, target.scope);
  };
  return { execute };
};
