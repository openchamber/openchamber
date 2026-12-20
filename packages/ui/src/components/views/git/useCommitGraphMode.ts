import { useState } from 'react';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const COMMIT_VIEW_KEY = 'openchamber.git.commitView';

export function useCommitGraphMode() {
  const [graph, setGraph] = useState(() => getSafeStorage().getItem(COMMIT_VIEW_KEY) === 'graph');
  return [graph, (next: boolean) => {
    getSafeStorage().setItem(COMMIT_VIEW_KEY, next ? 'graph' : 'list');
    setGraph(next);
  }] as const;
}
