import React from 'react';
import { useOpenCommentSource } from '@/components/comments/useOpenCommentSource';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { getContextObligatoryMessages } from '@/lib/contextObligatoryMessages';
import { guestMessageActionsFor } from '@/lib/guests/actions';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { useSourceControlDescriptorOf } from '@/lib/source-control/providers/registry';
import { useTrackerUrlMatcher } from '@/lib/trackers/matchTrackerUrl';
import { useMessageSelectionKeys, useMessageSelecting } from '@/stores/useMessageSelectionStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { findLiveSession } from '@/sync/live-aggregate';
import { getKnownSession } from '@/sync/known-session';
import { useSyncRuntime } from '@/sync/sync-context';
import { useChatColumnActions, useChatSessionSelection, useComposerTarget } from '../../../chatColumnSession';
import { useChatQuoteHighlightApi } from '../../../hooks/chatQuoteHighlightStore';
import { useOpenAttachment } from '../../../message/useOpenAttachment';
import { useOpenReceivedPage } from '../../../sharePages/received/openReceivedPage';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { useChatGuestScope } from '@/lib/guests/machine-scope-context';
import { useBtwForward } from '@/components/chat/btw/btwForwardContext';

export type NativeUserEnvironment = ReturnType<typeof useNativeUserEnvironment>;

const isPinned = (sessionId: string, id: string) =>
    getContextObligatoryMessages(useGlobalSessionsStore.getState().entityById.get(sessionId)).some((entry) => entry.id === id);

const watchPin = (sessionId: string, id: string, publish: () => void) => {
    let previous = isPinned(sessionId, id);
    return useGlobalSessionsStore.subscribe(() => {
        const next = isPinned(sessionId, id);
        if (previous === next) return;
        previous = next;
        publish();
    });
};

export function useNativeUserEnvironment(directory: string | undefined, sessionId: string) {
    const surface = useChatSurfaceMode();
    const { sessionId: columnSessionId } = useChatSessionSelection();
    const btwForward = useBtwForward();
    const selectionSessionId = surface === 'peek' ? (btwForward ? sessionId : null) : columnSessionId;
    const selecting = useMessageSelecting(selectionSessionId);
    const selectedKeys = useMessageSelectionKeys(selectionSessionId);
    const skills = useSkillsStore((state) => state.skills);
    const skillPaths = React.useMemo(() => new Map(skills.map(({ name, path }) => [name, path])), [skills]);
    const urls = useRepositoryUrlMatcher();
    const descriptorOf = useSourceControlDescriptorOf();
    const trackerUrls = useTrackerUrlMatcher();
    const openAttachment = useOpenAttachment(undefined);
    const openReceivedPage = useOpenReceivedPage();
    const commentSource = useOpenCommentSource(directory ?? null);
    const quoteHighlights = useChatQuoteHighlightApi();
    const theme = useOptionalThemeSystem()?.currentTheme;
    const themeVariant: 'light' | 'dark' = theme?.metadata.variant === 'light' ? 'light' : 'dark';
    const guestLinks = useGuestLinkRules();
    const actions = useGuestActions();
    const chatScope = useChatGuestScope();
    const guestActions = React.useMemo(() => guestMessageActionsFor(actions, 'user'), [actions]);
    const { focusInput } = useChatColumnActions();
    const composerTarget = useComposerTarget();
    const { childStores } = useSyncRuntime();
    const watchOriginTitle = React.useCallback((id: string, publish: (title: string | undefined) => void) => {
        const read = () => {
            const states = Array.from(childStores.children.values(), (store) => store.getState());
            publish((findLiveSession(states, id) ?? getKnownSession(id))?.title?.trim() || undefined);
        };
        const stopLive = childStores.subscribeAllSelected((state) => state.session, read);
        const stopGlobal = useGlobalSessionsStore.subscribe((state, previous) => {
            if (state.entityById.get(id) !== previous.entityById.get(id)) read();
        });
        read();
        return () => {
            stopLive();
            stopGlobal();
        };
    }, [childStores]);
    return React.useMemo(() => ({
        surface, sessionId: selectionSessionId, selecting, selectedKeys, skillPaths, urls, descriptorOf, trackerUrls, openAttachment, openReceivedPage,
        commentSource, quoteHighlights, theme, themeVariant, guestLinks, guestActions, chatScope, focusInput, composerTarget, btwForward, watchOriginTitle, isPinned, watchPin,
    }), [
        surface, selectionSessionId, selecting, selectedKeys, skillPaths, urls, descriptorOf, trackerUrls, openAttachment, openReceivedPage,
        commentSource, quoteHighlights, theme, themeVariant, guestLinks, guestActions, chatScope, focusInput, composerTarget, btwForward, watchOriginTitle,
    ]);
}
