import type { PlatformPath } from 'node:path';
import type { PersonalProjectSetup, SharedProjectDocument } from './contracts.js';
import { projectConfigFileStemOf } from './project-id.js';
import { projectSetupPatchToStored, projectSetupViewOf } from './project-setup.js';

const PERSONAL_SETUP_FILE = 'setup.json';

const PERSONAL_SETUP_KEYS = [
  'setup-worktree', 'setup-worktree-wait', 'setupWorktreeMode', 'teardownWorktree', 'createWorktreeCommand',
  'projectActions', 'projectActionsPrimaryId', 'draftStarters', 'hiddenSharedActionIds', 'sharedTrust',
  'projectPath',
];

const unionBy = <Entry>(target: Entry[], source: Entry[], keyOf: (entry: Entry) => string) => {
  const seen = new Set(target.map(keyOf));
  return [...target, ...source.filter((entry) => !seen.has(keyOf(entry)))];
};
const sameText = (entry: string) => entry;

const mergePersonalSetup = (target: SharedProjectDocument, source: SharedProjectDocument): SharedProjectDocument => {
  const into = projectSetupViewOf(target);
  const from = projectSetupViewOf(source);
  const lists: Partial<Pick<PersonalProjectSetup, 'setupWorktree' | 'teardownWorktree' | 'hiddenSharedActionIds' | 'projectActions' | 'draftStarters'>> = {};
  const present = (key: string) => Object.hasOwn(target, key) || Object.hasOwn(source, key);
  if (present('setup-worktree')) lists.setupWorktree = unionBy(into.setupWorktree, from.setupWorktree, sameText);
  if (present('teardownWorktree')) lists.teardownWorktree = unionBy(into.teardownWorktree, from.teardownWorktree, sameText);
  if (present('hiddenSharedActionIds')) lists.hiddenSharedActionIds = unionBy(into.hiddenSharedActionIds, from.hiddenSharedActionIds, sameText);
  if (present('projectActions')) lists.projectActions = unionBy(into.projectActions, from.projectActions, (action) => action.id);
  if (present('draftStarters')) lists.draftStarters = unionBy(into.draftStarters, from.draftStarters, (starter) => `${starter.type}:${starter.name}`);
  return { ...source, ...target, ...projectSetupPatchToStored(lists) };
};

const setupKeysOf = (document: SharedProjectDocument) => Object.fromEntries(Object.entries(document).filter(([key]) => PERSONAL_SETUP_KEYS.includes(key)));
const checkoutKeysOf = (document: SharedProjectDocument) => Object.fromEntries(Object.entries(document).filter(([key]) => !PERSONAL_SETUP_KEYS.includes(key)));

type Locked = <Result>(key: string, filePath: string, mutate: () => Promise<Result>) => Promise<Result>;

export const createPersonalSetupStorage = ({
  path, projectsDirPath, storageIdOf, sanitizeProjectID, withFileWriteLock, withProjectWriteLock,
  readJsonDocumentIfPresent, writeJsonDocumentAtomic, readCheckoutDocument, writeCheckoutDocument,
}: {
  path: Pick<PlatformPath, 'join'>;
  projectsDirPath: string;
  storageIdOf: (projectID: string) => string;
  sanitizeProjectID: (projectID: string | undefined) => string;
  withFileWriteLock: Locked;
  withProjectWriteLock: <Result>(projectID: string, mutate: () => Promise<Result>) => Promise<Result>;
  readJsonDocumentIfPresent: (filePath: string, missingCodes: string[]) => Promise<SharedProjectDocument | null>;
  writeJsonDocumentAtomic: (filePath: string, document: SharedProjectDocument) => Promise<void>;
  readCheckoutDocument: (projectID: string) => Promise<SharedProjectDocument>;
  writeCheckoutDocument: (projectID: string, document: SharedProjectDocument) => Promise<void>;
}) => {
  const setupPathOfStorage = (storageID: string) => path.join(projectsDirPath, projectConfigFileStemOf(sanitizeProjectID(storageID)), PERSONAL_SETUP_FILE);
  const resolveSetupPath = (projectID: string | undefined) => setupPathOfStorage(storageIdOf(sanitizeProjectID(projectID)));

  const withStorageLock = <Result>(storageID: string, mutate: () => Promise<Result>) => (
    withFileWriteLock(`setup:${sanitizeProjectID(storageID)}`, setupPathOfStorage(storageID), mutate)
  );
  const withSetupWriteLock = <Result>(projectID: string | undefined, mutate: (storageID: string) => Promise<Result>) => {
    const storageID = storageIdOf(sanitizeProjectID(projectID));
    return withStorageLock(storageID, () => mutate(storageID));
  };

  const readSetupOfStorage = async (storageID: string, checkoutProjectID: string) => {
    const current = await readJsonDocumentIfPresent(setupPathOfStorage(storageID), ['ENOENT']);
    if (current) return { document: setupKeysOf(current), inCheckout: false };
    return { document: setupKeysOf(await readCheckoutDocument(checkoutProjectID)), inCheckout: true };
  };
  const readSetup = async (projectID: string | undefined) => readSetupOfStorage(storageIdOf(sanitizeProjectID(projectID)), sanitizeProjectID(projectID));

  const writeSetupOfStorage = (storageID: string, document: SharedProjectDocument) => writeJsonDocumentAtomic(setupPathOfStorage(storageID), setupKeysOf(document));

  const removeSetupFromCheckoutUnlocked = async (projectID: string) => {
    const checkout = await readCheckoutDocument(projectID);
    if (PERSONAL_SETUP_KEYS.some((key) => Object.hasOwn(checkout, key))) await writeCheckoutDocument(projectID, checkoutKeysOf(checkout));
  };

  const adoptPersonalSetup = async ({ projectID, sourceStorageID, targetStorageID }: { projectID: string; sourceStorageID: string; targetStorageID: string }) => {
    if (sourceStorageID === targetStorageID) return;
    await withStorageLock(targetStorageID, () => withStorageLock(sourceStorageID, async () => {
      const source = await readSetupOfStorage(sourceStorageID, projectID);
      if (Object.keys(source.document).length === 0) return;
      if (source.inCheckout) await writeSetupOfStorage(sourceStorageID, source.document);
      const target = (await readJsonDocumentIfPresent(setupPathOfStorage(targetStorageID), ['ENOENT'])) ?? {};
      await writeSetupOfStorage(targetStorageID, mergePersonalSetup(target, source.document));
    }));
    await withProjectWriteLock(projectID, () => removeSetupFromCheckoutUnlocked(projectID));
  };

  return { resolveSetupPath, withSetupWriteLock, readSetup, readSetupOfStorage, writeSetupOfStorage, removeSetupFromCheckoutUnlocked, adoptPersonalSetup };
};
