import React from 'react';

import { appendInlineText } from '@/components/chat/composer/text';
import {
  attachSelectionCommentEditor,
  createSelectionCommentDictationKey,
  endSelectionCommentDictation,
  isSelectionCommentDictationHeld,
} from '@/components/chat/message/selectionCommentDictation';

export const useSelectionCommentDictation = (containerRef: React.RefObject<HTMLElement | null>) => {
  const [dictationKey, setDictationKeyState] = React.useState(createSelectionCommentDictationKey);
  const dictationKeyRef = React.useRef(dictationKey);
  const leavingRef = React.useRef<{ container: HTMLElement | null } | null>(null);
  const lastContainerRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    lastContainerRef.current = containerRef.current ?? lastContainerRef.current;
  });

  React.useLayoutEffect(() => {
    leavingRef.current = null;
    return () => {
      leavingRef.current = { container: lastContainerRef.current };
    };
  }, []);

  const adoptDictation = React.useCallback((key: string) => {
    dictationKeyRef.current = key;
    setDictationKeyState(key);
  }, []);

  const startDictationScope = React.useCallback(() => adoptDictation(createSelectionCommentDictationKey()), [adoptDictation]);

  const closeDictation = React.useCallback(() => {
    const leaving = leavingRef.current;
    const key = dictationKeyRef.current;
    const movedToAnotherRow = leaving !== null && !leaving.container?.isConnected;
    if (movedToAnotherRow && isSelectionCommentDictationHeld(key)) return;
    endSelectionCommentDictation(key);
  }, []);

  return { dictationKey, adoptDictation, startDictationScope, closeDictation };
};

export const useSelectionCommentEditor = (dictationKey: string, value: string, onChange: (value: string) => void): void => {
  const valueRef = React.useRef(value);
  const onChangeRef = React.useRef(onChange);
  React.useLayoutEffect(() => {
    valueRef.current = value;
    onChangeRef.current = onChange;
  });
  React.useLayoutEffect(() => attachSelectionCommentEditor(dictationKey, (text) => {
    const next = appendInlineText(valueRef.current, text);
    valueRef.current = next;
    onChangeRef.current(next);
  }), [dictationKey]);
};
