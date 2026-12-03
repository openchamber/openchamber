import type React from 'react';

export const userBubbleStyle = (fill: React.CSSProperties['backgroundColor']): React.CSSProperties => ({
    backgroundColor: fill,
    borderRadius: 'var(--radius-xl)',
    borderEndEndRadius: 'var(--radius-sm)',
});

export const USER_BUBBLE_SHELL_CLASS = 'px-5 py-3 shadow-none border';

export const USER_BUBBLE_HAIRLINE_CLASS = 'border-primary/5';
