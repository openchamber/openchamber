import React from 'react';
import { opencodeClient } from '@/lib/opencode/client';
import { traitsOf } from '@/lib/locations/traits';

type MissingFolder = { directory: string; from: 'probe' | 'send' | 'last' };
type FolderProbe = (directory: string) => Promise<'available' | 'missing' | 'unknown'>;

const statFolder: FolderProbe = (directory) => opencodeClient.getDirectoryAvailability(directory);

const lastMissing = new Set<string>();

export const wasFolderMissing = (directory: string | null | undefined): boolean => Boolean(directory && lastMissing.has(directory));

export const useFolderMissing = (directory: string | undefined, probe: FolderProbe = statFolder) => {
  const [seenDirectory, setSeenDirectory] = React.useState<string | undefined>(undefined);
  const [known, setKnown] = React.useState<MissingFolder | null>(null);
  if (seenDirectory !== directory) {
    setSeenDirectory(directory);
    setKnown(directory && wasFolderMissing(directory) ? { directory, from: 'last' } : null);
  }
  const latestDirectory = React.useRef(directory);
  latestDirectory.current = directory;

  const recheck = React.useCallback(() => {
    if (!directory) return;
    void probe(directory).then((availability) => {
      if (availability === 'unknown') return;
      if (availability === 'missing') lastMissing.add(directory);
      else lastMissing.delete(directory);
      if (latestDirectory.current !== directory) return;
      setKnown((current) => {
        if (availability === 'missing') return { directory, from: 'probe' };
        return current?.directory === directory ? null : current;
      });
    });
  }, [directory, probe]);

  React.useEffect(() => {
    recheck();
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [recheck]);

  const markMissing = React.useCallback(() => {
    if (!directory) return;
    lastMissing.add(directory);
    setKnown({ directory, from: 'send' });
  }, [directory]);

  const current = directory && known?.directory === directory ? known : null;
  const clearSendMark = React.useCallback(() => {
    if (directory && current?.from !== 'probe') lastMissing.delete(directory);
    setKnown((shown) => (shown?.from === 'probe' ? shown : null));
  }, [current, directory]);

  return { tracked: Boolean(directory), missing: current !== null, confirmed: current?.from === 'probe', recheck, markMissing, clearSendMark };
};

export const useProjectFolderMissing = (directory: string | undefined): boolean => useFolderMissing(traitsOf(directory).foreignDisk ? undefined : directory).missing;
