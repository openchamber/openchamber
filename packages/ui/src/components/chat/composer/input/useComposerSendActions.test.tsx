import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import type { FollowUpBehavior } from '@/stores/messageQueueStore';
import { createComposerText } from '../state/composerText';
import { useComposerSendActions } from './useComposerSendActions';

type Moment = {
    followUpBehavior: FollowUpBehavior;
    phase?: 'idle' | 'busy' | 'retry';
    firstSendPending?: boolean;
    commentOpen?: boolean;
    btw?: boolean;
    pageWaiting?: boolean;
    inputMode?: 'normal' | 'shell';
};

const composerText = createComposerText('Focus on the tests');

let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let actions: ReturnType<typeof useComposerSendActions>;
let paths: string[];

// The same functions on every render, as in the app: new ones would refresh a callback that missed a change.
const getCurrentInputSnapshot = () => ({ message: composerText.get(), hasContent: true });
const handleQueueMessage = async () => { paths.push('queue'); };
const handleSubmitRef: Parameters<typeof useComposerSendActions>[0]['sendHandlers']['handleSubmitRef'] = {
    current: async (options) => { paths.push(options?.delivery ?? 'send'); },
};
const commentIsOpen = () => true;
const noCommentIsOpen = () => false;

function Probe({ followUpBehavior, phase = 'busy', firstSendPending, commentOpen, btw, pageWaiting, inputMode = 'normal' }: Moment) {
    actions = useComposerSendActions({
        inlineContext: { isMobileCommentOpen: commentOpen ? commentIsOpen : noCommentIsOpen, hasDrafts: false },
        language: { guestCommands: [] },
        sendAvailability: {
            pendingFirstSend: firstSendPending ? { draftId: 1, sessionCreated: false } : null,
            getCurrentInputSnapshot,
            isPageWaiting: pageWaiting ?? false,
        },
        sendHandlers: { handleSubmitRef },
        sessionScope: { isBtwActive: btw ?? false, inputMode, currentSessionId: 'ses_1' },
        sessionLifecycle: { currentSessionPhase: phase, autoReviewRunning: false },
        queueState: { followUpBehavior },
        queueActions: { handleQueueMessage },
        editorState: { composerRef: { current: null } },
        draftText: { composerText, setMessage: () => undefined, currentChatDraftIdentityRef: { current: null } },
    });
    return null;
}

const pathsTaken = async (moment: Moment) => {
    await act(async () => { root.render(<Probe {...moment} />); });
    const taken = (press: () => void) => {
        paths = [];
        press();
        return paths;
    };
    return { main: taken(actions.handlePrimaryAction), alternate: taken(actions.handleAlternateAction) };
};

describe('useComposerSendActions', () => {
    beforeEach(() => {
        dom = installHookTestDom();
        root = createRoot(dom.container);
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        useConnectionRecoveryStore.setState({ actionsUnavailable: false });
        dom.restore();
    });

    for (const phase of ['busy', 'retry'] as const) {
        test(`during a turn (${phase}) the main action follows the setting and the alternate does the opposite`, async () => {
            expect(await pathsTaken({ followUpBehavior: 'queue', phase })).toEqual({ main: ['queue'], alternate: ['steer'] });
            expect(await pathsTaken({ followUpBehavior: 'steer', phase })).toEqual({ main: ['steer'], alternate: ['queue'] });
        });
    }

    test('both actions send normally once the turn ends in an open composer', async () => {
        for (const followUpBehavior of ['queue', 'steer'] as const) {
            await pathsTaken({ followUpBehavior, phase: 'busy' });
            expect(await pathsTaken({ followUpBehavior, phase: 'idle' })).toEqual({ main: ['send'], alternate: ['send'] });
        }
    });

    const plainSends: [string, Partial<Moment>][] = [
        ['the text is a shell command', { inputMode: 'shell' }],
        ['a BTW question is open', { btw: true }],
        ['a page waits for its answer', { pageWaiting: true }],
    ];
    for (const [name, moment] of plainSends) {
        test(`both actions send normally when ${name}`, async () => {
            for (const followUpBehavior of ['queue', 'steer'] as const) {
                expect(await pathsTaken({ followUpBehavior, ...moment })).toEqual({ main: ['send'], alternate: ['send'] });
            }
        });
    }

    const blocked: [string, Partial<Moment>, boolean][] = [
        ['the server is unreachable', {}, true],
        ['the first send is pending', { firstSendPending: true }, false],
        ['a comment is open', { commentOpen: true }, false],
    ];
    for (const [name, moment, offline] of blocked) {
        test(`neither action does anything while ${name}`, async () => {
            useConnectionRecoveryStore.setState({ actionsUnavailable: offline });
            for (const followUpBehavior of ['queue', 'steer'] as const) {
                expect(await pathsTaken({ followUpBehavior, ...moment })).toEqual({ main: [], alternate: [] });
            }
        });
    }
});
