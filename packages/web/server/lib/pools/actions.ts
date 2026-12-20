export const squadActions = [
  { action: 'squad.create', title: 'Start a squad', description: 'A standing group of agents with one queue, for many similar tasks or shared resources. squad:{goal,approvedModels:["provider/model"]} starts discovery. First approved model is the default. Optional tasks, roles and limit. Questions and final report wake this session' },
  { action: 'squad.list', title: 'List my squads', description: 'Squads owned by this session' },
  { action: 'squad.status', title: 'Read squad progress', description: 'Requires squadId. Free slots, claimable tasks, spend, and per task how long it runs or why it waits (waitingFor)' },
  { action: 'squad.configure', title: 'Change squad roles', description: 'squadId and squad:{roles?:[{name,model,instructions?,limit?,target?}],removeRoles?,tasks?,limit?,approvedModels?,expectedRevision?}. Replaces listed queued or blocked tasks. Role changes apply to future claims' },
  { action: 'squad.enqueue', title: 'Add squad work', description: 'squadId and squad:{tasks:[{key,brief,role?,dependsOn?:keys[],resources?:exclusiveNames[],acceptance?}]}' },
  { action: 'squad.knowledge', title: 'Share squad facts', description: 'Owner or active worker: squadId and optional squad:{knowledge?:["fact"],query?,after?,limit?}. Search text or source, oldest first. While hasMore, pass back after with the same query. No wake' },
  { action: 'squad.answer', title: 'Answer a worker', description: 'squadId and squad:{key,answer} to retry a blocked task' },
  { action: 'squad.pause', title: 'Pause new claims', description: 'Requires squadId' },
  { action: 'squad.resume', title: 'Resume claims', description: 'Requires squadId' },
  { action: 'squad.stop', title: 'Stop a squad', description: 'Requires squadId' },
  { action: 'squad.result', title: 'Read squad results', description: 'squadId returns summaries and evidence' },
];
