import React from 'react';

import type { ChatQuoteHighlightApi, ChatQuoteMark } from '@/components/chat/hooks/chatQuoteHighlightStore';

export const usePublishedChatQuoteMarks = (highlights: ChatQuoteHighlightApi | null, marks: ChatQuoteMark[]): void => {
    const publisher = React.useId();
    React.useLayoutEffect(() => {
        highlights?.publishMarks(publisher, marks);
    }, [highlights, marks, publisher]);
    React.useLayoutEffect(() => () => highlights?.publishMarks(publisher, []), [highlights, publisher]);
};
