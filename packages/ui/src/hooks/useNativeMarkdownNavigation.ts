import React from 'react';
import { useI18n } from '@/lib/i18n';
import { useOpenChatLink } from '@/components/chat/useOpenChatLink';
import { useOpenMarkdownFile, useRevealMarkdownPath } from '@/components/chat/markdown/markdownFileReferences';
import { useOpenTappedMarkdownFile } from './useMarkdownFileLink';
import { useComposerTarget } from '@/components/chat/chatColumnSession';

export interface MarkdownActions {
  openFile: ReturnType<typeof useOpenMarkdownFile>;
  openTapped: ReturnType<typeof useOpenTappedMarkdownFile>;
  openChatLink: ReturnType<typeof useOpenChatLink>;
  revealPath: ReturnType<typeof useRevealMarkdownPath>;
  t: ReturnType<typeof useI18n>['t'];
  guestAttachTarget: string | null;
}

export function useNativeMarkdownNavigation(directory: string, publish: (actions: MarkdownActions | null) => void): void {
  const { t } = useI18n();
  const openFile = useOpenMarkdownFile();
  const openTapped = useOpenTappedMarkdownFile();
  const openChatLink = useOpenChatLink(directory);
  const revealPath = useRevealMarkdownPath();
  const guestAttachTarget = useComposerTarget();
  React.useLayoutEffect(() => {
    publish({ openFile, openTapped, openChatLink, revealPath, t, guestAttachTarget });
    return () => publish(null);
  }, [publish, openFile, openTapped, openChatLink, revealPath, t, guestAttachTarget]);
}
