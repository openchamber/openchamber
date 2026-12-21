import React from 'react';

export const useAccountKeysReady = (ready: boolean, onReady: () => void): void => {
  React.useEffect(() => {
    if (ready) onReady();
  }, [ready, onReady]);
};
