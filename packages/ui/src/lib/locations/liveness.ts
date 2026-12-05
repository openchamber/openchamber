import { getSpaceMark, isSpaceDirectoryStopped, useSpaceDirectoryStopped } from '@/lib/spaces/spaces-store';
import { spaceIdOfLocation } from './location';
import { isNodeUnreachable, nodeMarkOf, useNodesStore } from './nodes-store';
import { traitsOf } from './traits';

export const isDirectoryOffline = (directory: string | null | undefined): boolean => {
  switch (traitsOf(directory).liveness) {
    case 'always': return false;
    case 'space-list': return isSpaceDirectoryStopped(directory);
    case 'nodes-mark': return isNodeUnreachable(nodeMarkOf(useNodesStore.getState().nodes, directory));
  }
};

export const isDirectoryUnreachable = (directory: string | null | undefined): boolean => (
  traitsOf(directory).liveness === 'nodes-mark' && isNodeUnreachable(nodeMarkOf(useNodesStore.getState().nodes, directory))
);

export const useDirectoryUnreachable = (directory: string | null | undefined): boolean => (
  useNodesStore((state) => traitsOf(directory).liveness === 'nodes-mark' && isNodeUnreachable(nodeMarkOf(state.nodes, directory)))
);

export const useDirectoryOffline = (directory: string | null | undefined): boolean => {
  const spaceStopped = useSpaceDirectoryStopped(directory);
  const nodeUnreachable = useDirectoryUnreachable(directory);
  return spaceStopped || nodeUnreachable;
};

export const isDirectoryListIncomplete = (directory: string | null | undefined): boolean => {
  switch (traitsOf(directory).liveness) {
    case 'always': return false;
    case 'space-list': {
      const spaceId = spaceIdOfLocation(directory);
      const mark = spaceId === null ? null : getSpaceMark(spaceId);
      return mark !== null && mark.state !== 'complete';
    }
    case 'nodes-mark': {
      const mark = nodeMarkOf(useNodesStore.getState().nodes, directory);
      return mark !== null && mark.state !== 'complete';
    }
  }
};
