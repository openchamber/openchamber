import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { appendInlineText } from "@/components/chat/composer/text";

export type SelectionCommentDictation = {
  attachSelectionCommentEditor: (key: string, insert: (text: string) => void) => () => void;
  createSelectionCommentDictationKey: () => string;
  endSelectionCommentDictation: (key: string) => void;
  isSelectionCommentDictationHeld: (key: string) => boolean;
};

export function useSelectionCommentDictation(
  isRowDetached: () => boolean,
  dictation: SelectionCommentDictation,
) {
  const [dictationKey, setDictationKey] = useState(dictation.createSelectionCommentDictationKey);
  const keyRef = useRef(dictationKey);
  const leaving = useRef(false);

  useLayoutEffect(() => {
    leaving.current = false;
    return () => { leaving.current = true; };
  }, []);

  const adoptDictation = useCallback((key: string) => {
    keyRef.current = key;
    setDictationKey(key);
  }, []);

  const startDictationScope = useCallback(() => {
    adoptDictation(dictation.createSelectionCommentDictationKey());
  }, [adoptDictation, dictation]);

  const closeDictation = useCallback(() => {
    const key = keyRef.current;
    if (leaving.current && isRowDetached() && dictation.isSelectionCommentDictationHeld(key)) return;
    dictation.endSelectionCommentDictation(key);
  }, [dictation, isRowDetached]);

  return { dictationKey, adoptDictation, startDictationScope, closeDictation };
}

export function useSelectionCommentEditor(
  dictationKey: string,
  value: string,
  onChange: (value: string) => void,
  dictation: SelectionCommentDictation,
): void {
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);

  useLayoutEffect(() => {
    valueRef.current = value;
    onChangeRef.current = onChange;
  });
  useLayoutEffect(() => dictation.attachSelectionCommentEditor(dictationKey, (text) => {
    const next = appendInlineText(valueRef.current, text);
    valueRef.current = next;
    onChangeRef.current(next);
  }), [dictation, dictationKey]);
}
