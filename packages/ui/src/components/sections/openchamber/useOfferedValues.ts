import React from 'react';

export const useOfferedValues = <Value extends string | number>(steps: readonly Value[], value: Value | null): Value[] => {
  const [own, setOwn] = React.useState<Value[]>([]);
  if (value !== null && !steps.includes(value) && !own.includes(value)) setOwn([...own, value]);
  return [...steps, ...own];
};
