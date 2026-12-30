import React from 'react';

const LIST_FOLD_MIN_HIDDEN = 2;

export const useListFold = (resetKey: string | null): [boolean, () => void] => {
  const [state, setState] = React.useState({ key: resetKey, open: false });
  const open = state.key === resetKey && state.open;
  const toggle = React.useCallback(() => {
    setState((current) => ({ key: resetKey, open: !(current.key === resetKey && current.open) }));
  }, [resetKey]);
  return [open, toggle];
};

export const shouldFoldRows = (total: number, limit: number): boolean => total - limit >= LIST_FOLD_MIN_HIDDEN;
