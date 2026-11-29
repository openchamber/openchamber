import React from 'react';
import { createPortal } from 'react-dom';
import type { PluginConfig } from 'streamdown';
import { isRunnableLanguage } from '@/lib/opencode/reply-command';
import { useNativeMarkdownNavigation, type MarkdownActions } from '@/hooks/useNativeMarkdownNavigation';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { MarkdownCodeActions } from '../../../markdown/MarkdownCode';
import { useReplyCommandCode } from '../../../markdown/markdownCodeSource';
import { MarkdownMediaProvider } from '../../../markdown/MarkdownMediaContext';
import { MarkdownPresentationContext, type MarkdownPresentation } from '../../../markdown/MarkdownPresentationContext';

export interface IslandEntry {
  id: number;
  host: HTMLElement;
  render: (state: IslandRenderState) => React.ReactNode;
}

export interface IslandRenderState {
  presentation: MarkdownPresentation;
  plugins: PluginConfig;
  streaming: boolean;
}

function Navigation({ directory, publish }: {
  directory: string;
  publish: (actions: MarkdownActions | null) => void;
}) {
  useNativeMarkdownNavigation(directory, publish);
  return null;
}

export function NativeMarkdownIslands({
  entries, state, content, sessionId, messageId, mediaMode, navigation, publish,
}: {
  entries: readonly IslandEntry[];
  state: IslandRenderState;
  content: string;
  sessionId?: string;
  messageId: string;
  mediaMode: 'assistant' | 'local';
  navigation: boolean;
  publish: (actions: MarkdownActions | null) => void;
}) {
  const { presentation } = state;
  return (
    <MarkdownPresentationContext.Provider value={presentation}>
      {navigation && <Navigation directory={presentation.directory} publish={publish} />}
      <MarkdownMediaProvider
        content={content}
        mode={mediaMode}
        directory={presentation.directory}
        settled={presentation.settled}
        sessionId={sessionId}
        messageId={messageId}
        onShowPopup={presentation.onShowPopup}
      >
        {entries.map((entry) => createPortal(<IslandContent entry={entry} state={state} />, entry.host, String(entry.id)))}
      </MarkdownMediaProvider>
    </MarkdownPresentationContext.Provider>
  );
}

const IslandContent = React.memo(({ entry, state }: { entry: IslandEntry; state: IslandRenderState }) => entry.render(state));

function RunnableActions({ reply, directory, source, language, output, proposal }: CodeActionsProps & {
  reply: NonNullable<MarkdownPresentation['settledReply']>;
  directory: string;
}) {
  const ReplyCommandCode = useReplyCommandCode();
  if (!ReplyCommandCode) return <MarkdownCodeActions source={source} proposal={proposal} />;
  return (
    <ReplyCommandCode reply={reply} directory={directory} language={language} source={source}>
      {(command) => <>
        <MarkdownCodeActions source={source} proposal={proposal} command={command?.button} />
        {command?.output && createPortal(command.output, output)}
      </>}
    </ReplyCommandCode>
  );
}

interface CodeActionsProps {
  source: string;
  language: string;
  output: HTMLElement;
  proposal: boolean;
}

export function NativeCodeActions({ presentation, ...props }: CodeActionsProps & { presentation: MarkdownPresentation }) {
  const surface = useChatSurfaceMode();
  const reply = presentation.settledReply;
  return reply && surface !== 'peek' && isRunnableLanguage(props.language) && props.source.trim()
    ? <RunnableActions {...props} reply={reply} directory={presentation.directory} />
    : <MarkdownCodeActions source={props.source} proposal={props.proposal} />;
}
