import React from 'react';
import { fetchProjectIdentity, type ProjectIdentityView } from '@/lib/projectIdentityApi';

type ProjectIdentityLoad =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; view: ProjectIdentityView };

export const useProjectIdentity = (projectPath: string) => {
  const [load, setLoad] = React.useState<ProjectIdentityLoad>({ state: 'loading' });
  const requestRef = React.useRef(0);

  const reload = React.useCallback(async () => {
    const request = ++requestRef.current;
    setLoad({ state: 'loading' });
    try {
      const view = await fetchProjectIdentity(projectPath);
      if (request === requestRef.current) setLoad({ state: 'ready', view });
    } catch {
      if (request === requestRef.current) setLoad({ state: 'failed' });
    }
  }, [projectPath]);

  React.useEffect(() => {
    void reload();
    return () => {
      requestRef.current += 1;
    };
  }, [reload]);

  return { load, reload };
};
