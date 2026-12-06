import React from 'react';
import type { SatelliteProject } from '@/lib/locations/nodes-api';
import { useMachineList } from './useMachineList';

const isPreparing = (project: SatelliteProject) => project.state === 'unknown' || project.state === 'cloning' || project.state === 'sending_files';

export function useKeptProjectProgress(machineId: string | null) {
  const [project, setProject] = React.useState<SatelliteProject | null>(null);
  const preparing = project !== null && isPreparing(project);
  const { machines, error } = useMachineList(preparing);
  const latest = machines?.find((machine) => machine.id === machineId)?.satellite.find((entry) => entry.identity === project?.identity);

  React.useEffect(() => {
    if (latest && !isPreparing(latest)) setProject(latest);
  }, [latest]);

  return { project, setProject, preparing, error };
}
