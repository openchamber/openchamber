import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useDraftRemoteTarget } from '../locations/useDraftRemoteTarget';
import { panelContentDirectory } from './space-creation-requests';
import { isSpaceDirectory } from './space-route';

export const useGitPanelInSpace = (): boolean => isSpaceDirectory(panelContentDirectory(useDraftRemoteTarget(), useEffectiveDirectory()));
