import React from 'react';

export const useNotifyLoadError = (failed: boolean, onLoadError?: () => void): void => {
  const onLoadErrorRef = React.useRef(onLoadError);
  onLoadErrorRef.current = onLoadError;
  React.useEffect(() => {
    if (failed) onLoadErrorRef.current?.();
  }, [failed]);
};
