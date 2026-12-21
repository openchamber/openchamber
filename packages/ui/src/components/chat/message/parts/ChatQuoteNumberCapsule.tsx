import React from 'react';

import { cn } from '@/lib/utils';

import { quoteCapsulePlacer } from '../quoteCapsulePlacer';
import { CHAT_QUOTE_CAPSULE_CLASS } from './chatQuoteCapsule';

interface ChatQuoteNumberCapsuleProps {
    number: number;
    className?: string;
}

export const ChatQuoteNumberCapsule: React.FC<ChatQuoteNumberCapsuleProps> = ({ number, className }) => (
    <span
        aria-hidden="true"
        data-chat-quote-number={number}
        className={cn(CHAT_QUOTE_CAPSULE_CLASS, className)}
        style={{ width: quoteCapsulePlacer.widthOf(number) }}
    >
        {number}
    </span>
);
