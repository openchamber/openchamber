import React from 'react';
import { useProjectActionsContext } from '@/hooks/useProjectActionsContext';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { isDraftSpaceWithoutFolder } from '@/lib/spaces/space-creation-requests';
import { ProjectActionsScope } from './ProjectActionsScope';

export const ProjectActionsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const context = useProjectActionsContext();
  const draftSpace = useDraftRemoteTarget();
  const projectRef = isDraftSpaceWithoutFolder(draftSpace) ? null : context?.projectRef ?? null;
  const directory = draftSpace?.kind === 'ready' ? draftSpace.directory : context?.directory ?? '';
  return (
    <ProjectActionsScope projectRef={projectRef} directory={directory}>
      {children}
    </ProjectActionsScope>
  );
};
