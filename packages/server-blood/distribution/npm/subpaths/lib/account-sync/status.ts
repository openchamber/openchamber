import { binding } from '../../native.js';
import type { createStatusBoard as Factory, NamespaceStatus, SyncStatusSnapshot } from '../../../contracts/lib/account-sync/status.js';

type Board = Map<string, NamespaceStatus>;
const update = binding<(board: Board, name: string, patch?: Partial<NamespaceStatus>) => void>('account.statusUpdate');
const read = binding<(board: Board) => SyncStatusSnapshot>('account.statusSnapshot');
export const createStatusBoard: typeof Factory = (namespaces, now, onStatus) => {
  const board: Board = new Map();
  for (const name of namespaces) update(board, name);
  const snapshot = () => read(board);
  let emitted = 0;
  let timer: NodeJS.Timeout | undefined;
  function emit() {
    emitted = now();
    onStatus?.(snapshot());
  }
  return {
    set(name, patch) {
      update(board, name, patch);
      if (!onStatus) return;
      const delay = emitted + 1000 - now();
      if (delay <= 0) emit();
      else timer ??= setTimeout(() => { timer = undefined; emit(); }, delay);
    },
    snapshot,
    namespacesIn: state => [...board].filter(([, value]) => value.state === state).map(([name]) => name),
  };
};
