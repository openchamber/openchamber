import type * as API from '../../../contracts/lib/message-queue/skills.js';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { LOCATION_PLUGINS_NOT_READY, waitForPluginList } from '../opencode/location-plugins.js';
export type { SkillInstruction } from '../../../contracts/lib/message-queue/skills.js';

type Selection = { attached: { id: string; name: string }[]; unresolved: string[] };
const resolve = binding<<Catalog>(names: string[], catalog: Catalog) => Selection>('mqSchedule.resolveSkills');
const plan = binding<(names: string[], previous?: API.SkillInstruction[]) => { selected: API.SkillInstruction[]; missing: string[] }>('mqSchedule.plan');
const instruction = binding<(names: string[]) => string>('mqSchedule.text');
const missingSkill = binding<(error: Parameters<typeof API.parseQueuedSkills>[0]) => boolean>('mqSchedule.missingSkill');
export const parseQueuedSkills = binding<typeof API.parseQueuedSkills>('mqSchedule.names');
export const parseSkillInstructions = binding<typeof API.parseSkillInstructions>('mqSchedule.instructions');
type Scope = { directory: string | undefined; query: Record<string, string> };
export const catalogScope = (directory: string | undefined): Scope => ({ directory, query: directory ? { 'location[directory]': directory } : {} });
export const awaitCatalog: typeof API.awaitCatalog = async (fetch, directory) => {
  const ready = await waitForPluginList(async () => {
    const plugins = await fetch('/api/plugin', catalogScope(directory));
    return Array.isArray(plugins) ? plugins : [];
  });
  if (!ready) throw new Error(LOCATION_PLUGINS_NOT_READY);
};

export const createQueuedSkills: typeof API.createQueuedSkills = ({ openCodeFetch, persist, now }) => ({
  async prepare(sessionId, directory, item, command, commit) {
    const path = `/api/session/${encodeURIComponent(sessionId)}`;
    const post = <Payload extends object>(route: string, body: Payload) => openCodeFetch(`${path}/${route}`, { directory, method: 'POST', body });
    const names = item.skills ?? [];
    let catalog: Awaited<ReturnType<typeof openCodeFetch>> | undefined;
    if (!command && names.length) {
      try {
        await awaitCatalog(openCodeFetch, directory);
        catalog = await openCodeFetch('/api/skill', catalogScope(directory));
      } catch (error) {
        console.warn('[message-queue] could not list skills; naming them in an instruction instead:', error instanceof Error ? error.message : error);
      }
    }
    const { attached, unresolved } = resolve(names, catalog);
    let revert: Promise<void> | undefined;
    const commitStagedRevert = () => revert ??= commit();
    async function admit(group: string[]) {
      const previous = item.skillInstructions;
      const { selected, missing } = plan(group, previous);
      if (missing.length) {
        const row = { id: createMessageId(now()), names: missing };
        item.skillInstructions = [...previous ?? [], row];
        try { await persist(); } catch (error) {
          if (previous) item.skillInstructions = previous;
          else delete item.skillInstructions;
          throw error;
        }
        selected.push(row);
      }
      await commitStagedRevert();
      for (const row of selected) await post('synthetic', { id: row.id, text: instruction(row.names), resume: false });
    }
    return {
      commitStagedRevert,
      async admitUnresolved() { if (unresolved.length) await admit(unresolved); },
      async sendPrompt(text, files, agent, metadata) {
        const body = { text, ...metadata && { metadata }, ...files.length && { files }, ...agent && { agents: [{ name: agent }] } };
        if (attached.length) {
          try { await post('prompt', { ...body, skills: attached.map(({ id }) => ({ id })) }); return; }
          catch (error) {
            if (!missingSkill(error)) throw error;
            await admit(attached.map(skill => skill.name));
          }
        }
        await post('prompt', body);
      },
    };
  },
});
