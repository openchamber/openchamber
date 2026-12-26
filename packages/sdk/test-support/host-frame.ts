import type { HostFrame } from '../src/host.ts';
import type { GuestMessage } from '../src/contract.ts';

type Listener = (event: Event) => void;

export const createFrame = (): HostFrame & { dispatch: (event: Event) => void; posted: GuestMessage[]; postMessage: (message: GuestMessage) => void; listenerCount: (type: string) => number } => {
  const listeners = new Map<string, Set<Listener>>();
  const posted: GuestMessage[] = [];
  const postMessage = (message: GuestMessage) => {
    posted.push(message);
  };
  return {
    parent: { postMessage },
    postMessage,
    addEventListener: (type: string, listener: Listener) => {
      const group = listeners.get(type) ?? new Set<Listener>();
      group.add(listener);
      listeners.set(type, group);
    },
    removeEventListener: (type: string, listener: Listener) => { listeners.get(type)?.delete(listener); },
    dispatch: (event: Event) => {
      for (const listener of listeners.get(event.type) ?? []) listener(event);
    },
    posted,
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
};
