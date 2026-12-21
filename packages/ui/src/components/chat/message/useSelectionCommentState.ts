import React from 'react';

export function useSelectionCommentState() {
  const [commentMode, setCommentModeState] = React.useState(false);
  const commentModeRef = React.useRef(false);
  const [commentText, setCommentTextState] = React.useState('');
  const hasCommentTextRef = React.useRef(false);

  const setCommentMode = React.useCallback((active: boolean) => {
    commentModeRef.current = active;
    setCommentModeState(active);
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
  }, []);

  const isCommentProtected = React.useCallback(
    () => commentModeRef.current && hasCommentTextRef.current,
    [],
  );

  return {
    commentMode,
    commentModeRef,
    commentText,
    setCommentMode,
    setCommentText,
    resetComment,
    isCommentProtected,
  };
}
