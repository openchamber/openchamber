import { useCallback, useState } from 'react';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const COMMIT_VIEW_KEY = 'openchamber.git.commitView';
const COMMIT_PAGE_SIZE = 50;

export function useCommitHistoryView() {
  const [commitLimit, setCommitLimit] = useState(COMMIT_PAGE_SIZE);
  const loadMoreCommits = useCallback(() => setCommitLimit((limit) => limit + COMMIT_PAGE_SIZE), []);
  const [graphMode, setGraph] = useState(() => getSafeStorage().getItem(COMMIT_VIEW_KEY) === 'graph');
  const setGraphMode = (next: boolean) => {
    getSafeStorage().setItem(COMMIT_VIEW_KEY, next ? 'graph' : 'list');
    setGraph(next);
  };
  return { commitLimit, loadMoreCommits, graphMode, setGraphMode };
}
