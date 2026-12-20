import * as React from 'react';
import { fetchScheduledTaskCounts, type TaskCounts } from '@/lib/scheduledTasksApi';

export const useScheduledTaskCounts = () => {
  const [answer, setAnswer] = React.useState<{ counts: TaskCounts | null } | null>(null);
  const [listed, setListed] = React.useState<TaskCounts>({});

  React.useEffect(() => {
    let current = true;
    fetchScheduledTaskCounts().then(
      (counts) => { if (current) setAnswer({ counts }); },
      (error) => {
        console.warn('[ScheduledTasks] task counts are unavailable:', error);
        if (current) setAnswer({ counts: null });
      },
    );
    return () => { current = false; };
  }, []);

  const recordCount = React.useCallback((projectID: string, count: number) => {
    setListed((previous) => (previous[projectID] === count ? previous : { ...previous, [projectID]: count }));
  }, []);
  const counts = React.useMemo(
    () => (answer?.counts ? { ...answer.counts, ...listed } : null),
    [answer, listed],
  );
  return { counts, countsSettled: answer !== null, recordCount };
};
