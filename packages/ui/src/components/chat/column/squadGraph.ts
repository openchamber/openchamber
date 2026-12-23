import type { SquadRow } from '@/hooks/usePoolDetails';

type Level = string[];
type Edge = { sources: Level; targets: Level };
const signature = (keys: string[]) => JSON.stringify([...keys].sort());

type GraphTask = Pick<SquadRow, 'key' | 'dependsOn' | 'dependencies' | 'verifies'>;

export function squadGraph(tasks: GraphTask[]) {
  const verifiers = new Map<string, string>();
  for (const task of tasks) if (task.verifies) verifiers.set(task.verifies, task.key);
  const parents = new Map<string, string[]>();
  const edges = tasks.map(task => {
    const keys = new Set(task.dependencies ?? task.dependsOn);
    if (!task.dependencies) {
      if (task.verifies) keys.add(task.verifies);
      for (const key of task.dependsOn) {
        const verifier = verifiers.get(key);
        if (verifier && verifier !== task.key) keys.add(verifier);
      }
    }
    parents.set(task.key, [...keys]);
    const dependsOn = [...keys].filter(key => {
      const verifier = verifiers.get(key);
      return !verifier || !keys.has(verifier);
    });
    return { key: task.key, dependsOn };
  });
  return { parents, flows: squadFlows(edges) };
}

function squadFlows(tasks: Pick<SquadRow, 'key' | 'dependsOn'>[]) {
  const groups = new Map<string, Edge>();
  const sources = new Set<string>();
  for (const task of tasks) {
    if (!task.dependsOn.length) continue;
    const inputs = task.dependsOn;
    const id = signature(inputs);
    const edge = groups.get(id) ?? { sources: inputs, targets: [] };
    edge.targets.push(task.key);
    groups.set(id, edge);
    for (const key of inputs) sources.add(key);
  }
  const flows: Level[][] = [];
  const emitted = new Set<Edge>();
  const downstream = new Set(Array.from(groups.values(), edge => signature(edge.targets)));
  function append(first: Edge) {
    if (emitted.has(first)) return;
    const levels = [first.sources];
    let edge: Edge | undefined = first;
    while (edge && !emitted.has(edge)) {
      emitted.add(edge);
      levels.push(edge.targets);
      edge = groups.get(signature(edge.targets));
    }
    flows.push(levels);
  }
  for (const [id, edge] of groups) if (!downstream.has(id)) append(edge);
  for (const edge of groups.values()) append(edge);
  const independent = tasks.filter(task => !task.dependsOn.length && !sources.has(task.key));
  if (independent.length) flows.push([independent.map(task => task.key)]);
  return flows;
}
