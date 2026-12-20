import React from 'react';

const MAX_FIELD_HEIGHT_PX = 120;

export function useFittedCommentField(field: React.RefObject<HTMLTextAreaElement | null>, text: string): void {
  React.useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, MAX_FIELD_HEIGHT_PX)}px`;
  }, [field, text]);
}
