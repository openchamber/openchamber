import React from 'react';

const turnIdOfNode = (node: Node | null): string | null => {
  const element = node instanceof Element ? node : node?.parentElement;
  return element?.closest('[data-turn-row]')?.getAttribute('data-turn-row') ?? null;
};

export function useSelectionCommentState() {
  const [commentMode, setCommentModeState] = React.useState(false);
  const commentModeRef = React.useRef(false);
  const [commentText, setCommentTextState] = React.useState('');
  const [commentTurnId, setCommentTurnId] = React.useState<string | null>(null);
  const hasCommentTextRef = React.useRef(false);

  const setCommentMode = React.useCallback((active: boolean, turnNode?: Node | null) => {
    commentModeRef.current = active;
    setCommentModeState(active);
    setCommentTurnId(active ? turnIdOfNode(turnNode ?? document.getSelection()?.anchorNode ?? null) : null);
  }, []);

  const setCommentText = React.useCallback((next: string) => {
    hasCommentTextRef.current = next.trim().length > 0;
    setCommentTextState(next);
  }, []);

  const resetComment = React.useCallback(() => {
    commentModeRef.current = false;
    hasCommentTextRef.current = false;
    setCommentModeState(false);
    setCommentTextState('');
    setCommentTurnId(null);
  }, []);

  const isCommentProtected = React.useCallback(
    () => commentModeRef.current && hasCommentTextRef.current,
    [],
  );

  return {
    commentMode,
    commentModeRef,
    commentText,
    commentTurnId,
    setCommentMode,
    setCommentText,
    resetComment,
    isCommentProtected,
  };
}
