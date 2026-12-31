import { projectConfigFileStemOf } from './project-id.js';
import { projectSetupPatchToStored, projectSetupViewOf } from './project-setup.js';
import type { SharedProjectDocument } from './contracts.js';
import type * as API from '../../../contracts/lib/projects/personal-setup-storage.js';

const personal = new Set([
  'setup-worktree', 'setup-worktree-wait', 'setupWorktreeMode', 'teardownWorktree', 'createWorktreeCommand',
  'projectActions', 'projectActionsPrimaryId', 'draftStarters', 'hiddenSharedActionIds', 'sharedTrust', 'projectPath',
]);
function select(document: SharedProjectDocument, setup: boolean) {
  return Object.fromEntries(Object.entries(document).filter(([key]) => personal.has(key) === setup));
}
function combine(target: SharedProjectDocument, source: SharedProjectDocument) {
  const into = projectSetupViewOf(target);
  const from = projectSetupViewOf(source);
  const patch: SharedProjectDocument = {};
  function add<T>(key: string, field: string, left: T[], right: T[], identity: (item: T) => string) {
    if (!Object.hasOwn(target, key) && !Object.hasOwn(source, key)) return;
    const keys = new Set(left.map(identity));
    patch[field] = left.concat(right.filter(item => !keys.has(identity(item))));
  }
  add('setup-worktree', 'setupWorktree', into.setupWorktree, from.setupWorktree, value => value);
  for (const key of ['teardownWorktree', 'hiddenSharedActionIds'] as const) add(key, key, into[key], from[key], value => value);
  add('projectActions', 'projectActions', into.projectActions, from.projectActions, entry => entry.id);
  add('draftStarters', 'draftStarters', into.draftStarters, from.draftStarters, item => `${item.type}:${item.name}`);
  return { ...source, ...target, ...projectSetupPatchToStored(patch) };
}
export const createPersonalSetupStorage: typeof API.createPersonalSetupStorage = ({
  path, projectsDirPath, storageIdOf, sanitizeProjectID, withFileWriteLock, withProjectWriteLock,
  readJsonDocumentIfPresent, writeJsonDocumentAtomic, readCheckoutDocument, writeCheckoutDocument,
}) => {
  const storage = (id?: string) => storageIdOf(sanitizeProjectID(id));
  const file = (id: string) => path.join(projectsDirPath, projectConfigFileStemOf(sanitizeProjectID(id)), 'setup.json');
  const locked = <T>(id: string, task: () => Promise<T>) => withFileWriteLock(`setup:${sanitizeProjectID(id)}`, file(id), task);
  const read = (id: string) => readJsonDocumentIfPresent(file(id), ['ENOENT']);
  const writeSetupOfStorage = (id: string, doc: SharedProjectDocument) => writeJsonDocumentAtomic(file(id), select(doc, true));
  async function readSetupOfStorage(id: string, project: string) {
    const saved = await read(id);
    return { document: select(saved ?? await readCheckoutDocument(project), true), inCheckout: !saved };
  }
  async function removeSetupFromCheckoutUnlocked(id: string) {
    const doc = await readCheckoutDocument(id);
    if (Object.keys(doc).some(key => personal.has(key))) await writeCheckoutDocument(id, select(doc, false));
  }
  return {
    readSetupOfStorage, writeSetupOfStorage, removeSetupFromCheckoutUnlocked,
    resolveSetupPath: project => file(storage(project)),
    withSetupWriteLock(project, work) {
      const id = storage(project);
      return locked(id, () => work(id));
    },
    readSetup: async project => readSetupOfStorage(storage(project), sanitizeProjectID(project)),
    async adoptPersonalSetup({ projectID, sourceStorageID: source, targetStorageID: target }) {
      if (source === target) return;
      await locked(target, () => locked(source, async () => {
        const { document, inCheckout } = await readSetupOfStorage(source, projectID);
        if (!Object.keys(document).length) return;
        if (inCheckout) await writeSetupOfStorage(source, document);
        await writeSetupOfStorage(target, combine(await read(target) ?? {}, document));
      }));
      await withProjectWriteLock(projectID, () => removeSetupFromCheckoutUnlocked(projectID));
    },
  };
};
