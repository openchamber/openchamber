import { autoCandidates, draftChoice, type AutoSources } from '@openchamber/web/server/lib/nodes/auto.js';

declare const old: AutoSources;
const query = { identity: null, model: null, localName: 'here' };
const prior = await autoCandidates(old, { ...query, caller: 'agent' });
const free: number = prior.candidates[0].free;
const sources = { nodes: old.nodes, liveOf: old.liveOf, local: async () => ({ included: true, running: 1, models: null }) };
const score: number = (await autoCandidates(sources, query)).candidates[0].health.score;
await draftChoice(sources, '/', query);
export { free, score };
