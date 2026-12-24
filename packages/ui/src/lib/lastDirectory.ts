import { getRuntimeKey, isTransientRuntimeKey } from '@/lib/runtime-switch';

type LastDirectoryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const DIRECTORY_KEY = 'lastDirectory';
const OWNER_KEY = 'lastDirectoryOwner';

export const writeLastDirectory = (storage: LastDirectoryStorage, directory: string | null): void => {
  const runtimeKey = getRuntimeKey();
  const owner = !isTransientRuntimeKey(runtimeKey)
    ? runtimeKey
    : storage.getItem(DIRECTORY_KEY) === directory ? storage.getItem(OWNER_KEY) : null;
  storage.removeItem(OWNER_KEY);
  if (!directory) {
    storage.removeItem(DIRECTORY_KEY);
    return;
  }
  storage.setItem(DIRECTORY_KEY, directory);
  if (owner) storage.setItem(OWNER_KEY, owner);
};

export const isLastDirectoryOwnedBy = (storage: LastDirectoryStorage, runtimeKey: string): boolean =>
  storage.getItem(OWNER_KEY) === runtimeKey;
