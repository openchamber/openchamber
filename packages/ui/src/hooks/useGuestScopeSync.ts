import React from 'react';

import { useChatSessionSelection } from '@/components/chat/chatColumnSession';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { setGuestScopePaths, toGuestScopePaths } from '@/lib/guests/folders';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { machineProjectOfPlace } from '@/lib/locations/useMachineSessionEvidence';
import { useSpaceProjectDirectory } from '@/lib/spaces/spaces-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

export const useGuestScopeOf = (directory: string | null, sessionId: string | null = null): readonly string[] => {
  const projectPath = useProjectContextOwner(directory)?.path ?? null;
  const spaceProjectPath = useSpaceProjectDirectory(directory);
  const machineMark = useNodeMark(nodeIdOfLocation(directory));
  const machineProjectPath = useGlobalSessionsStore((state) => machineProjectOfPlace(machineMark, sessionId, directory, state)?.directory ?? null);
  return React.useMemo(() => toGuestScopePaths([directory, projectPath, spaceProjectPath, machineProjectPath]), [directory, machineProjectPath, projectPath, spaceProjectPath]);
};

export const useGuestScopeSync = (): void => {
  const { sessionId } = useChatSessionSelection();
  const paths = useGuestScopeOf(useEffectiveDirectory() ?? null, sessionId);
  React.useLayoutEffect(() => {
    setGuestScopePaths(paths);
  }, [paths]);
};
