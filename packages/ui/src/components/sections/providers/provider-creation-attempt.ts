import { getRuntimeKey } from '@/lib/runtime-switch';
import { generateUuid } from '@/lib/uuid';

export function providerCreationAttempt(directory: string, id: string) {
  const key = `provider-creation:${JSON.stringify([getRuntimeKey(), directory, id])}`;
  return {
    pending: () => Boolean(sessionStorage.getItem(key)),
    begin: () => {
      const attempt = sessionStorage.getItem(key) || generateUuid();
      sessionStorage.setItem(key, attempt);
      return attempt;
    },
    finish: () => sessionStorage.removeItem(key),
  };
}
