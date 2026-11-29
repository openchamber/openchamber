import React from 'react';
import { useOpenCommentSource } from '@/components/comments/useOpenCommentSource';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { useSourceControlDescriptorOf } from '@/lib/source-control/providers/registry';
import { useTrackerUrlMatcher } from '@/lib/trackers/matchTrackerUrl';
import { useMessageSelectionKeys, useMessageSelecting } from '@/stores/useMessageSelectionStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useChatSessionSelection } from '../../../chatColumnSession';
import { useChatQuoteHighlightApi } from '../../../hooks/chatQuoteHighlightStore';
import { useOpenAttachment } from '../../../message/useOpenAttachment';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';

export type NativeUserEnvironment = ReturnType<typeof useNativeUserEnvironment>;

export function useNativeUserEnvironment(directory: string | undefined) {
    const surface = useChatSurfaceMode();
    const { sessionId } = useChatSessionSelection();
    const selecting = useMessageSelecting(sessionId);
    const selectedKeys = useMessageSelectionKeys(sessionId);
    const skills = useSkillsStore((state) => state.skills);
    const skillPaths = React.useMemo(() => new Map(skills.map(({ name, path }) => [name, path])), [skills]);
    const urls = useRepositoryUrlMatcher();
    const descriptorOf = useSourceControlDescriptorOf();
    const trackerUrls = useTrackerUrlMatcher();
    const openAttachment = useOpenAttachment(undefined);
    const commentSource = useOpenCommentSource(directory ?? null);
    const quoteHighlights = useChatQuoteHighlightApi();
    const theme = useOptionalThemeSystem()?.currentTheme;
    const themeVariant: 'light' | 'dark' = theme?.metadata.variant === 'light' ? 'light' : 'dark';
    const guestLinks = useGuestLinkRules();
    return React.useMemo(() => ({
        surface, sessionId, selecting, selectedKeys, skillPaths, urls, descriptorOf, trackerUrls, openAttachment,
        commentSource, quoteHighlights, theme, themeVariant, guestLinks,
    }), [
        surface, sessionId, selecting, selectedKeys, skillPaths, urls, descriptorOf, trackerUrls, openAttachment,
        commentSource, quoteHighlights, theme, themeVariant, guestLinks,
    ]);
}
