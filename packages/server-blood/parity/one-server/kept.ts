// What a person would miss. Taken before an update, a crash or a way back, and compared after it.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Any, Person, check, messages, note, project, root, state } from './kit.ts';

const words = (text: string) => [...new Set(text.match(/\b[a-z]+-[a-z0-9]{9,}\b(?:\.end)?/g) ?? [])].sort();
export const taken = async (who: Person): Promise<Record<string, Any>> => {
  const s = state.read(), body = async (at: string) => (await who.get(at)).body;
  const settings = await body('/api/config/settings'), knowledge = await body(`/api/project-context/${s.P}`);
  const chats: Record<string, Any> = {};
  for (const one of s.chats ?? []) chats[one.id] = words(await messages(who, one.id));
  return {
    projects: settings?.projects?.map((one: Any) => [one.id, one.path, one.label]), active: settings?.activeProjectId, reasoning: settings?.showReasoningTraces, enter: settings?.sendOnEnter,
    notes: knowledge?.notes?.map((one: Any) => one.body).filter((one: string) => /^Kept/.test(one)), todos: knowledge?.todos?.map((one: Any) => one.text).filter((one: string) => /^Kept/.test(one)), plans: knowledge?.plans?.map((one: Any) => one.title),
    plan: (await who.get(`/api/project-context/${s.P}/plans/${knowledge?.plans?.[0]?.id}`)).text.includes('Kept plan'),
    draft: (await body('/api/session-drafts'))?.drafts?.find?.((one: Any) => one.text === 'Kept draft')?.text, folder: (await body('/api/session-folders'))?.foldersMap?.[project]?.map((one: Any) => [one.name, one.sessionIds]),
    magic: (await body('/api/magic-prompts'))?.overrides ?? (await who.get('/api/magic-prompts')).text.includes('Kept magic'),
    schedules: (await body(`/api/projects/${s.P}/scheduled-tasks`))?.tasks?.map((one: Any) => [one.id, one.name, one.enabled, one.schedule]),
    extension: (await body('/api/guests'))?.guests?.map((one: Any) => [one.id, one.enabled, one.capabilities?.granted]),
    machines: (await body('/api/openchamber/nodes'))?.nodes?.map((one: Any) => [one.id, one.serverId, one.agents]),
    devices: (await body('/api/client-auth/clients'))?.clients?.map((one: Any) => [one.id, one.label, one.clientKind, one.revokedAt]),
    relay: (await body('/api/openchamber/relay/status'))?.serverId, chats,
  };
};
export const same = (before: Any, after: Any, what: string) => {
  let fine = true;
  for (const key of Object.keys(before)) { const [was, is] = [JSON.stringify(before[key]), JSON.stringify(after[key])]; if (was !== is) { fine = false; note('DIFFERENT', { what, key, was: was?.slice(0, 700), is: is?.slice(0, 700) }); } }
  return check(fine, `${what}: everything is in its place`);
};
export const keep = (name: string, value: Any) => writeFileSync(path.join(root, `${name}.json`), JSON.stringify(value, null, 1));
