import React from 'react';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSessionTurnActivity } from '@/sync/global-session-status';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useScopedBlockingForms, useScopedBlockingPermissions, useSessionSelector } from '@/sync/sync-context';
import { afterDelay } from '@/lib/timing/afterDelay';
import { daypartAt, msUntilNextDaypart, type Daypart } from './daypart';

type Activity = 'idle' | 'busy' | 'waiting' | 'failed';

const useDaypart = (): Daypart => {
  const [daypart, setDaypart] = React.useState(() => daypartAt(new Date().getHours()));
  React.useEffect(() => {
    let cancel = () => {};
    const refresh = () => {
      cancel();
      setDaypart(daypartAt(new Date().getHours()));
      cancel = afterDelay(msUntilNextDaypart(new Date()) + 1000, refresh);
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return daypart;
};

const selectFailed = (session: { outcome?: string } | undefined): boolean => session?.outcome === 'failed';

const useRunActivity = (sessionId: string | null, directory: string | undefined): Activity => {
  const turn = useSessionTurnActivity(sessionId ?? '');
  const failed = useSessionSelector(sessionId, directory, selectFailed);
  if (!sessionId) return 'idle';
  if (turn) return 'busy';
  return failed ? 'failed' : 'idle';
};

const useRootAttribute = (name: string, value: string | undefined) => {
  React.useLayoutEffect(() => {
    const root = document.documentElement;
    if (value) root.setAttribute(name, value);
    else root.removeAttribute(name);
    return () => root.removeAttribute(name);
  }, [name, value]);
};

function ActivityAttribute({ activity }: { activity: Activity }) {
  useRootAttribute('data-oc-activity', activity);
  return null;
}

function OpenSessionActivity({ sessionId, directory, run }: { sessionId: string; directory: string; run: Activity }) {
  const permissions = useScopedBlockingPermissions(sessionId, directory);
  const forms = useScopedBlockingForms(sessionId, directory);
  return <ActivityAttribute activity={permissions.length > 0 || forms.length > 0 ? 'waiting' : run} />;
}

export function ThemeStateAttributes() {
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const directory = useSessionUIStore((state) => state.currentSessionDirectory) || undefined;
  const run = useRunActivity(sessionId, directory);
  useRootAttribute('data-oc-agent', useConfigStore((state) => state.currentAgentName) || undefined);
  useRootAttribute('data-oc-daypart', useDaypart());
  return sessionId && directory
    ? <OpenSessionActivity sessionId={sessionId} directory={directory} run={run} />
    : <ActivityAttribute activity={run} />;
}
