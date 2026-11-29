import React from 'react';

import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { chatExternalLinkHref } from './chatExternalLinkHref';

import { useOpenChatLink } from '../../useOpenChatLink';

export const ChatExternalLink: React.FC<React.ComponentProps<'a'> & { href: string }> = ({ href, children, ...props }) => {
    const openChatLink = useOpenChatLink(useEffectiveDirectory() ?? '');
    const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        event.stopPropagation();
        openChatLink(href);
    };
    return <a {...props} href={chatExternalLinkHref(href)} target="_blank" rel="noopener noreferrer" onClick={handleClick}>{children}</a>;
};
