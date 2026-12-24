import { useFileReveal } from '@/hooks/useFileReveal';
import { traitsOf } from '@/lib/locations/traits';

import { useInitializeOpenInApps } from '../useFileOpenInApps';
import { type useFileScope } from './useFileScope';

export function useFileExternalActions({ scope }: {
  scope: Pick<ReturnType<typeof useFileScope>, 'root'>;
}) {
  const { root } = scope;
  const onThisComputer = !traitsOf(root).foreignDisk;
  const { canReveal, revealLabelKey, handleRevealPath } = useFileReveal(root);
  useInitializeOpenInApps();
  return { canReveal, revealLabelKey, onThisComputer, handleRevealPath };
}
