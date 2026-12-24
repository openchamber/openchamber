import React from 'react';

import { subscribeToFilePathMoves } from '@/lib/filePathMoves';
import { getRuntimeKey } from '@/lib/runtime-switch';

export const useFilePathMoves = (onMove: (from: string, to: string) => void): void => {
  const onMoveRef = React.useRef(onMove);
  onMoveRef.current = onMove;
  React.useEffect(() => subscribeToFilePathMoves(({ runtimeKey, from, to }) => {
    if (runtimeKey === getRuntimeKey()) onMoveRef.current(from, to);
  }), []);
};
