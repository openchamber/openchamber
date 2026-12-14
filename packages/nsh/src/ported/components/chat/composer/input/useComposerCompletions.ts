import type { useI18n } from '@/lib/i18n';
import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerReferenceDrafts } from '@/components/chat/composer/input/useComposerReferenceDrafts';
import type { useComposerMentionPaths } from '@/components/chat/composer/input/useComposerMentionPaths';
import type { useComposerLanguage } from '@/components/chat/composer/input/useComposerLanguage';
import type { useComposerDraftText } from '@/components/chat/composer/input/useComposerDraftText';
import type { useComposerAutocompleteState } from '@/components/chat/composer/input/useComposerAutocompleteState';
import type { ComposerSendHandlers } from '@/components/chat/composer/input/composerSendHandlers';
import type { CommandInfo } from '@/components/chat/CommandAutocomplete';
import type { Session } from '@/lib/opencode/model';
import { resolveGuestMention, type GuestMention } from '@/lib/guests/mentions';
import { withoutSnippetToken } from '@/lib/snippetNames';
import { sessionReference } from '@/components/chat/composer/sessionReferences';
import { buildSessionLink } from '@/lib/sessionLinks';
import { confirmMention } from '@/components/chat/composer/language/mentions';
import { lastPrefixSigilIndex } from '@/components/chat/composer/language/prefixTokens';
import { useComposerTextValue } from '@/components/chat/composer/state/composerText';
import { useStableHandler } from '@/components/chat/composer/input/useStableHandler';
import { toast } from '../../../../../ui/toast';
import type { useComposerEditorState } from './useComposerEditorState';

type Dependencies = {
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    autocompleteState: Pick<ReturnType<typeof useComposerAutocompleteState>, 'completingMentionRef' | 'closeAutocomplete' | 'openAutocomplete' | 'autocompleteQuery'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'confirmedMentionsRef' | 'composerText' | 'setMessage' | 'currentChatDraftIdentityRef'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    mentionPaths: Pick<ReturnType<typeof useComposerMentionPaths>, 'toMentionPath'>;
    language: Pick<ReturnType<typeof useComposerLanguage>, 'rememberSessionMentions'>;
    referenceDrafts: Pick<ReturnType<typeof useComposerReferenceDrafts>, 'handleGuestAttach'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'currentSessionId'>;
    sendHandlers: Pick<ComposerSendHandlers, 'handleSubmitRef'>;
};

// React refocuses after the next frame and the one after it, and once more 60 ms later, so the
// caret lands at the end after the editor reflows the replaced text. NSH applies view changes
// before its next turn, so each frame becomes a zero timer.
const NEXT_TURN_MS = 0;
const LATE_REFOCUS_MS = 60;

export function useComposerCompletions({
    editorState, autocompleteState, draftText, i18n, mentionPaths, language,
    referenceDrafts, sessionScope, sendHandlers,
}: Dependencies) {
    const { composerRef } = editorState;
    const { completingMentionRef, closeAutocomplete, openAutocomplete, autocompleteQuery } = autocompleteState;
    const { confirmedMentionsRef, composerText, setMessage, currentChatDraftIdentityRef } = draftText;
    const { t } = i18n;
    const { toMentionPath } = mentionPaths;
    const { rememberSessionMentions } = language;
    const { handleGuestAttach } = referenceDrafts;
    const { currentSessionId } = sessionScope;
    const { handleSubmitRef } = sendHandlers;

    const completeMentionSelection = useStableHandler((name: string) => {
        const editor = composerRef.current;
        if (!editor) return;
        const value = editor.getValue();
        const cursorPosition = editor.getSelection().start;
        const lastAtSymbol = value.substring(0, cursorPosition).lastIndexOf('@');
        const start = lastAtSymbol === -1 ? cursorPosition : lastAtSymbol;

        editor.focus();
        completingMentionRef.current = true;
        try {
            editor.replaceRange(start, cursorPosition, `@${name} `);
        } finally {
            completingMentionRef.current = false;
        }
        closeAutocomplete();
    });

    const handleAgentSelect = useStableHandler((name: string) => {
        confirmMention(name.toLowerCase(), confirmedMentionsRef.current);
        completeMentionSelection(name);
    });

    const handleFileSelect = useStableHandler((file: { name: string; path: string; relativePath?: string }) => {
        const mentionPath = (file.relativePath && file.relativePath.trim().length > 0)
            ? file.relativePath.trim()
            : (toMentionPath(file.path) || file.name);
        confirmMention(mentionPath, confirmedMentionsRef.current);
        completeMentionSelection(mentionPath);
    });

    const replaceTypedToken = (tokenStart: (textBeforeCursor: string) => number, text: string) => {
        const editor = composerRef.current;
        const message = editor?.getValue() ?? composerText.get();
        const cursorPosition = editor?.getSelection().start ?? message.length;
        const start = tokenStart(message.substring(0, cursorPosition));
        closeAutocomplete();
        editor?.focus();
        if (start === -1) return;
        if (editor) editor.replaceRange(start, cursorPosition, text, start + text.length);
        else setMessage(message.substring(0, start) + text + message.substring(cursorPosition));
    };

    const handleSessionSelect = useStableHandler((session: Session) => {
        rememberSessionMentions([sessionReference(session)]);
        replaceTypedToken((text) => {
            const lastAtSymbol = text.lastIndexOf('@');
            return lastAtSymbol === -1 ? text.length : lastAtSymbol;
        }, `${buildSessionLink(session.id)} `);
    });

    const handleExtensionMentionSelect = useStableHandler((mention: GuestMention) => {
        const editor = composerRef.current;
        if (editor) {
            editor.focus();
            const value = editor.getValue();
            const cursorPosition = editor.getSelection().start;
            const lastAtSymbol = value.substring(0, cursorPosition).lastIndexOf('@');
            if (lastAtSymbol !== -1) editor.replaceRange(lastAtSymbol, cursorPosition, '');
        }
        closeAutocomplete();
        const pickedIn = JSON.stringify(currentChatDraftIdentityRef.current);
        void resolveGuestMention(mention).then((item) => {
            if (!item) {
                toast.error(t('chat.composer.extensionMention.failed', { title: mention.title, extension: mention.label }));
                return;
            }
            if (JSON.stringify(currentChatDraftIdentityRef.current) === pickedIn) handleGuestAttach(item);
        });
    });

    const handleSkillSelect = useStableHandler((skillName: string) => {
        replaceTypedToken((text) => lastPrefixSigilIndex(text, '$'), `$${skillName} `);
    });

    const handleSnippetSelect = useStableHandler((_snippet: unknown, trigger: string) => {
        replaceTypedToken((text) => {
            const lastHashSymbol = text.lastIndexOf('#');
            return lastHashSymbol === -1 ? text.length : lastHashSymbol;
        }, `#${trigger} `);
    });

    const snippetDraftText = useComposerTextValue(
        composerText,
        (text) => (openAutocomplete === 'snippet' ? withoutSnippetToken(text, autocompleteQuery) : undefined),
    );

    const handleSnippetDraftSaved = useStableHandler((typedName: string) => {
        setMessage(withoutSnippetToken(composerText.get(), typedName));
    });

    const handleEmojiSelect = useStableHandler((emoji: string) => {
        replaceTypedToken((text) => Math.max(0, text.length - autocompleteQuery.length - 1), `${emoji} `);
    });

    const handleCommandSelect = useStableHandler((command: CommandInfo) => {
        if (command.name === 'btw' && currentSessionId) {
            closeAutocomplete();
            void handleSubmitRef.current({ presetText: '/btw' });
            return;
        }
        const text = `/${command.name} `;
        const editor = composerRef.current;
        if (editor) editor.replaceRange(0, editor.getValue().length, text, text.length);
        else setMessage(text);

        closeAutocomplete();

        const refocus = () => {
            if (composerRef.current) {
                try {
                    composerRef.current.focus({ preventScroll: true });
                } catch {
                    composerRef.current.focus();
                }
                composerRef.current.setSelection(composerRef.current.getValue().length, composerRef.current.getValue().length);
            }
        };

        setTimeout(() => {
            refocus();
            setTimeout(refocus, NEXT_TURN_MS);
        }, NEXT_TURN_MS);
        setTimeout(refocus, LATE_REFOCUS_MS);
    });

    return {
        handleCommandSelect, handleSkillSelect, handleSnippetSelect, snippetDraftText,
        handleSnippetDraftSaved, handleFileSelect, handleAgentSelect, handleSessionSelect,
        handleExtensionMentionSelect, handleEmojiSelect,
    };
}
