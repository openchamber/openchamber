import React from 'react';
import {
    ChatColumnActionsContext,
    ChatColumnIdentityContext,
    ChatColumnSessionContext,
    type ChatColumnActions,
    type ChatColumnSession,
} from '../chatColumnSession';
import { useColumnComposerReferenceCleanup } from '@/hooks/useColumnComposerReferenceCleanup';
import { MobileCommentComposerContext, type useMobileCommentComposerOwner } from '../composer/comment/MobileCommentComposerContext';
import { ChatGuestMachine } from './ChatGuestMachine';
import { DraftTitleProvider } from './DraftTitleProvider';
import { ChatQuoteHighlightContext, type useChatQuoteHighlightStore } from '../hooks/chatQuoteHighlightStore';

export const ChatColumnProviders: React.FC<{
    session: ChatColumnSession;
    actions: ChatColumnActions;
    mobileCommentComposer: ReturnType<typeof useMobileCommentComposerOwner>;
    quoteHighlights: ReturnType<typeof useChatQuoteHighlightStore>;
    children: React.ReactNode;
}> = ({ session, actions, mobileCommentComposer, quoteHighlights, children }) => {
    const columnId = React.useId();
    useColumnComposerReferenceCleanup(columnId);
    return (
        <ChatColumnIdentityContext.Provider value={columnId}>
            <ChatColumnSessionContext.Provider value={session}>
                <ChatColumnActionsContext.Provider value={actions}>
                    <MobileCommentComposerContext.Provider value={mobileCommentComposer}>
                        <ChatQuoteHighlightContext.Provider value={quoteHighlights}>
                            <DraftTitleProvider><ChatGuestMachine>{children}</ChatGuestMachine></DraftTitleProvider>
                        </ChatQuoteHighlightContext.Provider>
                    </MobileCommentComposerContext.Provider>
                </ChatColumnActionsContext.Provider>
            </ChatColumnSessionContext.Provider>
        </ChatColumnIdentityContext.Provider>
    );
};
