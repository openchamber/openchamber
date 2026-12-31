import type * as API from '../../contracts/lib/data-dir-migration.js';

const describe = <T>(cause: T) => cause instanceof Error ? cause.message : String(cause);
export const migrateLegacyUserDirs: typeof API.migrateLegacyUserDirs = async ({
  fsPromises: fs, path, dataDir, legacyRoot, warn = () => {}, entries = ['projects', 'themes', 'speech-models'],
}) => {
  const moved: string[] = [];
  if (path.resolve(dataDir) === path.resolve(legacyRoot)) return moved;
  const exists = (target: string) => fs.access(target).then(() => true, () => false);
  for (const entry of entries) {
    const from = path.join(legacyRoot, entry);
    const to = path.join(dataDir, entry);
    if (await exists(to) || !await exists(from)) continue;
    try {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.cp(from, to, { recursive: true, errorOnExist: true, force: false });
      moved.push(entry);
    } catch (error) {
      await fs.rm(to, { recursive: true, force: true }).catch(() => {});
      warn(`Failed to copy ${from} to ${to}: ${describe(error)}`);
    }
  }
  return moved;
};
export const ensureChatsDir: typeof API.ensureChatsDir = async ({ fsPromises, chatsDir, warn = () => {} }) => {
  try {
    await fsPromises.mkdir(chatsDir, { recursive: true });
    return true;
  } catch (error) {
    warn(`Could not create the chats folder ${chatsDir}: ${describe(error)}`);
    return false;
  }
};
