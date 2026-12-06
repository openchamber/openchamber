import React from 'react';
import { listSatelliteFiles } from '@/lib/locations/nodes-api';

type SatelliteFile = Awaited<ReturnType<typeof listSatelliteFiles>>[number];

export function useSatelliteFiles(directory: string, enabled: boolean) {
  const [files, setFiles] = React.useState<SatelliteFile[] | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!directory || !enabled) return;
    const controller = new AbortController();
    setFiles(null);
    setFailed(false);
    listSatelliteFiles(directory, controller.signal).then(setFiles, () => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [directory, enabled]);

  return { files, failed };
}
