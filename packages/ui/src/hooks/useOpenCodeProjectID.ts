import React from 'react';

import { resolveUsageProjectID } from '@/lib/opencode/session-stats';

type Resolution = { directory: string; projectID: string | null };

export function useOpenCodeProjectID(directory: string | null): string | null {
  const [resolution, setResolution] = React.useState<Resolution | null>(null);
  React.useEffect(() => {
    if (!directory) return undefined;
    let current = true;
    resolveUsageProjectID(directory)
      .then((projectID) => {
        if (current) setResolution({ directory, projectID });
      })
      .catch(() => {
        if (current) setResolution({ directory, projectID: null });
      });
    return () => {
      current = false;
    };
  }, [directory]);
  return resolution && resolution.directory === directory ? resolution.projectID : null;
}
