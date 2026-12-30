import React from 'react';

export const useTargetScopedState = <T,>(targetKey: string, initialValue: T) => {
  const [stored, setStored] = React.useState<{ key: string; value: T }>(() => ({
    key: targetKey,
    value: initialValue,
  }));
  if (stored.key !== targetKey) {
    setStored({ key: targetKey, value: initialValue });
  }
  const value = stored.key === targetKey ? stored.value : initialValue;
  const setValue = React.useCallback((next: T) => {
    setStored({ key: targetKey, value: next });
  }, [targetKey]);
  return [value, setValue] as const;
};
