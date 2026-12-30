import type { ContextWindowMessage } from './protocol';

type OwnerComposerWrite =
  | { kind: 'text'; text: string }
  | Omit<Extract<ContextWindowMessage, { kind: 'ask-about-page' }>, 'ownerId' | 'runtimeKey'>;

let forward: ((write: OwnerComposerWrite) => void) | null = null;

export const setOwnerComposerForwarder = (next: ((write: OwnerComposerWrite) => void) | null): void => {
  forward = next;
};

export const sendToOwnerComposer = (write: OwnerComposerWrite): boolean => {
  if (!forward) return false;
  forward(write);
  return true;
};
