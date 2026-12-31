import React from 'react';
import { FireworksAnimation } from '@/components/ui/FireworksAnimation';
import type { CelebrationOptions } from '@/components/ui/fireworksShows';
import { useFireworks } from '@/hooks/useFireworks';

interface FireworksContextValue {
  triggerFireworks: (options?: CelebrationOptions) => void;
}

const FireworksContext = React.createContext<FireworksContextValue | undefined>(undefined);

const NO_FIREWORKS: FireworksContextValue = { triggerFireworks: () => {} };

export const FireworksProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isActive, burstKey, show, triggerFireworks } = useFireworks();

  const value = React.useMemo<FireworksContextValue>(
    () => ({ triggerFireworks }),
    [triggerFireworks]
  );

  return (
    <FireworksContext.Provider value={value}>
      {children}
      <FireworksAnimation isActive={isActive} burstKey={burstKey} show={show} />
    </FireworksContext.Provider>
  );
};

// oxlint-disable-next-line react/only-export-components
export const useFireworksCelebration = (): FireworksContextValue => React.useContext(FireworksContext) ?? NO_FIREWORKS;
