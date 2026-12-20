import React from 'react';

import { useChatColumnActions, useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { selectSnippetsForDirectory, useSnippetsStore } from '@/stores/useSnippetsStore';
import { useInputStore } from '@/sync/input-store';

export const ComposerSnippetDirectoryContext = React.createContext<string | undefined>(undefined);

export const useCommentSnippetDirectory = (): string | undefined => {
  const ownComposer = React.useContext(ComposerSnippetDirectoryContext);
  const { pinned } = useChatColumnActions();
  const mainComposer = useInputStore((state) => (pinned ? undefined : state.composerAddress?.snippetDirectory));
  const transcript = useChatTranscriptDirectory();
  return ownComposer ?? mainComposer ?? transcript ?? undefined;
};

export const useCommentSnippetTriggers = (): ReadonlySet<string> => {
  const directory = useCommentSnippetDirectory();
  const snippets = useSnippetsStore((state) => selectSnippetsForDirectory(state, directory));
  return React.useMemo(() => new Set(
    snippets.flatMap((snippet) => [snippet.name, ...(snippet.aliases ?? [])].map((trigger) => trigger.toLowerCase())),
  ), [snippets]);
};
