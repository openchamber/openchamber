import type { ComposerReference } from '@/components/chat/composer/composerReferences';
import type { ComposerReferenceHandoff } from '@/components/chat/composer/pendingComposerReferences';

export type OwnerComposerWrite =
  | { kind: 'text'; text: string }
  | { kind: 'references'; references: ComposerReference[]; target: ComposerReferenceHandoff };

let forward: ((write: OwnerComposerWrite) => void) | null = null;

export const setOwnerComposerForwarder = (next: ((write: OwnerComposerWrite) => void) | null): void => {
  forward = next;
};

export const sendToOwnerComposer = (write: OwnerComposerWrite): boolean => {
  if (!forward) return false;
  forward(write);
  return true;
};
