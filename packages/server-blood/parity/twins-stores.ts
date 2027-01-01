// Twenty writes at once, ten through each server, each adding its own entry to one store. Then both servers read it.
// Notes hold only what old and Blood can answer alike: counts, no ids, ports or times.
import type { Answer, Place, Scene, Twin } from './twins.ts';

const both = async (place: Place) => {
  const first = await place.start();
  const second = await place.start();
  await Promise.all([first.ready(), second.ready()]);
  return [first, second] as const;
};

const burst = async (first: Twin, second: Twin, write: (twin: Twin, n: number) => Promise<Answer>) => {
  const answers = await Promise.all(Array.from({ length: 20 }, (_, n) => write(n % 2 ? first : second, n)));
  return answers.filter((answer) => answer.status < 300).length;
};

const listed = async (first: Twin, second: Twin, count: (twin: Twin) => Promise<number>) => {
  const [one, two] = await Promise.all([count(first), count(second)]);
  return [one, two];
};

const theme = (n: number) => ({
  theme: {
    metadata: { name: `Lab Theme ${n}`, variant: 'dark', description: 'Lab', version: '1.0.0', tags: [] },
    colors: {
      primary: { base: '#a277ff' },
      surface: { background: '#121117', foreground: '#e9e9ea', muted: '#0c0b11', mutedForeground: '#88878b', elevated: '#1c1b21' },
      interactive: { border: '#ffffff0c' },
      status: { error: '#ff6767', warning: '#ffca85', success: '#61ffca', info: '#82e2ff' },
      syntax: {
        base: {
          keyword: '#a277ff', string: '#61ffca', number: '#ff6767', function: '#82e2ff',
          variable: '#fdfdfd', type: '#61ffca', comment: '#6d6a7e', operator: '#c9c8ca',
        },
      },
    },
  },
});

export const stores: Scene[] = [
  {
    name: 'at once: session drafts',
    async play(place, note) {
      const [first, second] = await both(place);
      const accepted = await burst(first, second, (twin, n) => twin.ask('PUT', `/api/session-drafts/lab-draft-${n}`, {
        directory: place.project, text: `Lab draft ${n}`,
      }));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => ((await twin.ask('GET', '/api/session-drafts')).body?.drafts ?? []).length));
    },
  },
  {
    name: 'at once: agent memory',
    async play(place, note) {
      const [first, second] = await both(place);
      await first.ask('PUT', '/api/config/settings', { agentMemoryToolEnabled: true });
      await second.ask('PUT', '/api/config/settings', { agentMemoryToolEnabled: true });
      const accepted = await burst(first, second, (twin, n) => twin.ask('POST', '/api/openchamber/control', {
        action: 'memory.save',
        contextDirectory: place.project,
        input: {
          title: `Fact${n} Alpha${n}`,
          body: `Evidence${n} Beta${n}`,
          type: 'fact',
          scope: n % 4 < 2 ? 'global' : 'project',
        },
      }));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => {
        const { body } = await twin.ask('GET', `/api/agent-memory/all?projectId=${encodeURIComponent(place.projectId)}`);
        return (body?.global ?? []).length + (body?.project ?? []).length;
      }));
    },
  },
  {
    name: 'at once: session folders',
    async play(place, note) {
      const [first, second] = await both(place);
      const accepted = await burst(first, second, (twin, n) => twin.ask('PATCH', '/api/session-folders', {
        changes: [{
          type: 'create',
          scopeKey: place.project,
          folder: { id: `folder-${n}`, name: `Folder ${n}`, parentId: null, createdAt: 1700000000000 },
        }],
      }));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => {
        const { body } = await twin.ask('GET', '/api/session-folders');
        return (body?.foldersMap?.[place.project] ?? []).length;
      }));
    },
  },
  {
    name: 'at once: project notes, todos and plans',
    async play(place, note) {
      const [first, second] = await both(place);
      const at = `/api/project-context/${encodeURIComponent(place.projectId)}`;
      const accepted = await burst(first, second, (twin, n) => {
        if (n % 3 === 0) return twin.ask('POST', `${at}/notes`, { body: `Lab note ${n}` });
        if (n % 3 === 1) return twin.ask('POST', `${at}/todos`, { text: `Lab todo ${n}` });
        return twin.ask('POST', `${at}/plans`, { title: `Lab plan ${n}`, body: `Lab plan body ${n}` });
      });
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => {
        const { body } = await twin.ask('GET', at);
        return (body?.notes ?? []).length + (body?.todos ?? []).length + (body?.plans ?? []).length;
      }));
    },
  },
  {
    name: 'at once: custom themes',
    async play(place, note) {
      const [first, second] = await both(place);
      const accepted = await burst(first, second, (twin, n) => twin.ask('POST', '/api/config/themes', theme(n)));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => ((await twin.ask('GET', '/api/config/themes')).body?.themes ?? []).length));
    },
  },
  {
    name: 'at once: magic prompts',
    async play(place, note) {
      const [first, second] = await both(place);
      const accepted = await burst(first, second, (twin, n) => twin.ask('PUT', `/api/magic-prompts/lab.prompt.${n}`, {
        text: `Lab prompt ${n}`,
      }));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => Object.keys((await twin.ask('GET', '/api/magic-prompts')).body?.overrides ?? {}).length));
    },
  },
  {
    name: 'at once: paired devices',
    async play(place, note) {
      const [first, second] = await both(place);
      const accepted = await burst(first, second, (twin, n) => twin.ask('POST', '/api/client-auth/pairing/sessions', {
        label: `Lab device ${n}`, clientName: `Lab device ${n}`, includeRelay: false,
      }));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => ((await twin.ask('GET', '/api/client-auth/pairing/sessions')).body?.pending ?? []).length));
    },
  },
  {
    name: 'at once: git identities',
    async play(place, note) {
      const [first, second] = await both(place);
      const accepted = await burst(first, second, (twin, n) => twin.ask('POST', '/api/git/identities', {
        id: `lab-author-${n}`, name: `Lab Author ${n}`, userName: `Lab User ${n}`, userEmail: `lab${n}@example.invalid`,
      }));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => {
        const { body } = await twin.ask('GET', '/api/git/identities');
        return Array.isArray(body) ? body.length : 0;
      }));
    },
  },
  {
    name: 'at once: snippets',
    async play(place, note) {
      const [first, second] = await both(place);
      const accepted = await burst(first, second, (twin, n) => twin.ask('POST', `/api/config/snippets/lab-snippet-${n}`, {
        content: `Lab snippet ${n}`, scope: 'global',
      }));
      note('writes accepted', accepted);
      note('listed', await listed(first, second, async (twin) => {
        const { body } = await twin.ask('GET', '/api/config/snippets');
        return Array.isArray(body) ? body.length : 0;
      }));
    },
  },
];
