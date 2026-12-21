import React from 'react';
import type { ToolRowContentProps } from '@/components/chat/message/parts/toolRow/types';

export function usePublishToolRowContent(content: ToolRowContentProps, publish: (content: ToolRowContentProps) => void): void {
    React.useLayoutEffect(() => publish(content), [content, publish]);
}
