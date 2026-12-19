import type { DiscoveredLoop, LoopDefinition } from '../scheduled-tasks/loops.js';
import type { JsonObject } from '../shared/json-values.js';
import type { ScheduledTask } from './contracts.js';

export const isRunInProgress = ({ state }: ScheduledTask) => state.lastStatus === 'running' || state.lastStatus === 'queued';

export const adoptLoopDefinition = (task: ScheduledTask, loop: { filePath: string; definition: LoopDefinition }, ownedHere: boolean) => {
  const { definition, filePath } = loop;
  const adopted = {
    ...task,
    ...definition,
    execution: { ...task.execution, ...definition.execution, check: definition.execution.check },
    loopFile: filePath,
  };
  if (ownedHere) {
    delete adopted.runsOn;
    delete adopted.syncEnabled;
  }
  return adopted;
};

export const loopAdoptionGuard = (tasks: ScheduledTask[], ownedHere: (task: ScheduledTask) => boolean) => {
  const runningLoopPaths = new Set(tasks.filter((task) => task.loopFile && isRunInProgress(task)).map((task) => task.loopFile));
  return (task: ScheduledTask, loop: { filePath: string }) => (
    Boolean(task.loopFile) || (ownedHere(task) && !runningLoopPaths.has(loop.filePath))
  );
};

export const holdUnapprovedLoops = (loops: DiscoveredLoop[], approvals: JsonObject, heldBack: Map<string, NonNullable<ScheduledTask['loopApproval']>>) => loops.map((loop) => {
  if (loop?.scope !== 'project' || loop.definition?.enabled !== true || approvals[loop.filePath] === loop.fingerprint) {
    return loop;
  }
  heldBack.set(loop.filePath, approvals[loop.filePath] ? 'outdated' : 'required');
  return { ...loop, definition: { ...loop.definition, enabled: false } };
});
