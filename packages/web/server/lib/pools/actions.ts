export const poolActions = [
  { action: 'pool.create', title: 'Start a team', description: 'A standing team with one queue, for many similar tasks or shared resources. pool:{goal,approvedModels:["provider/model"]} starts discovery. First approved model is the default. Optional tasks, roles and limit. Questions and final report wake this session' },
  { action: 'pool.list', title: 'List my teams', description: 'Teams owned by this session' },
  { action: 'pool.status', title: 'Read team progress', description: 'Requires poolId. Free slots, claimable tasks, spend, and per task how long it runs or why it waits (waitingFor)' },
  { action: 'pool.configure', title: 'Change team roles', description: 'poolId and pool:{roles?:[{name,model,instructions?,limit?,target?}],removeRoles?,tasks?,limit?,approvedModels?,expectedRevision?}. Replaces listed queued or blocked tasks. Role changes apply to future claims' },
  { action: 'pool.enqueue', title: 'Add team work', description: 'poolId and pool:{tasks:[{key,brief,role?,dependsOn?:keys[],resources?:exclusiveNames[],acceptance?}]}' },
  { action: 'pool.knowledge', title: 'Share team facts', description: 'Owner or active worker: poolId and optional pool:{knowledge?:["fact"],query?,after?,limit?}. Search text or source, oldest first. While hasMore, pass back after with the same query. No wake' },
  { action: 'pool.answer', title: 'Answer a worker', description: 'poolId and pool:{key,answer} to retry a blocked task' },
  { action: 'pool.pause', title: 'Pause new claims', description: 'Requires poolId' },
  { action: 'pool.resume', title: 'Resume claims', description: 'Requires poolId' },
  { action: 'pool.stop', title: 'Stop a team', description: 'Requires poolId' },
  { action: 'pool.result', title: 'Read team results', description: 'poolId returns summaries and evidence' },
];
