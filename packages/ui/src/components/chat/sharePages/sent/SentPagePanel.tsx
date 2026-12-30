import React from 'react';

import { useReadOnlyPreview, useSentPagePreview } from '@/hooks/useSentPagePreview';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import type { SharePageGroup } from '@/lib/share-pages/api';
import { SHARE_VIEWER_SOURCE } from '@/share-document/protocol';
import { useSharedPageTabTitle } from '@/hooks/useSharedPageTabTitle';
import { ShareDelivery } from '../SharedPageCard';
import { SharedPageActions, type PageAction } from '../inbox/SharedPageActions';
import { useSharePageGroup } from '../useSharePageGroup';
import { AnswerComparison } from './AnswerComparison';

type SentProps = { sessionId: string; callId: string; onOpenedChat?: () => void };

export function SentPagePanel(props: SentProps) {
  return <SentViewer key={`${props.sessionId}\n${props.callId}`} {...props} />;
}

function SentViewer({ sessionId, callId, onOpenedChat }: SentProps) {
  const { t } = useI18n();
  const available = !isVSCodeRuntime();
  const state = useSharePageGroup(sessionId, callId, available);
  const { group, turnOff } = state;
  useSharedPageTabTitle({ kind: 'sent', sessionId, callId }, group?.title ?? null);
  const ready = group?.documentState === 'ready';
  const { html, failed, retry } = useSentPagePreview(sessionId, callId, ready, turnOff);
  const [section, setSection] = React.useState<'preview' | 'recipients' | 'answers'>('preview');

  const route = { kind: 'sent', sessionId, callId } as const;
  const notice = (text: React.ReactNode) => (
    <div className="flex min-h-0 flex-1 items-center justify-center gap-1 p-4 text-sm text-muted-foreground">{text}</div>
  );
  const placeholder = (text: React.ReactNode) => (
    <div className="flex h-full min-h-0 flex-col">
      <SharedPageActions route={route} onOpenedChat={onOpenedChat} />
      {notice(text)}
    </div>
  );
  if (!available) return placeholder(t('chat.sharePage.unavailable'));
  if (state.turnedOff) return placeholder(t('chat.sharedPage.turnedOff'));
  if (state.missing) return placeholder(t('chat.sharePage.missing'));
  if (!group) return placeholder(state.error ? (
    <>{t('chat.sharePage.loadFailed')}<Button size="sm" variant="ghost" onClick={() => void state.reload()}>{t('chat.sharePage.retry')}</Button></>
  ) : <>{t('chat.sharePage.loading')}<BusyDots /></>);

  const answered = group.recipients.filter((person) => person.answer || person.answerSummary).length;
  const current = !ready || (section === 'answers' && !answered) ? 'recipients' : section;
  const actions: PageAction[] = [];
  if (ready) {
    actions.push({
      icon: 'eye', label: t('chat.sharePage.viewer.preview'), variant: 'chip',
      pressed: current === 'preview', onClick: () => setSection('preview'),
    }, {
      icon: 'group', label: `${t('chat.sharePage.viewer.recipients')} · ${group.recipients.length}`, variant: 'chip',
      pressed: current === 'recipients', onClick: () => setSection('recipients'),
    });
    if (answered) actions.push({
      icon: 'chat-check', label: `${t('chat.sharePage.viewer.answers')} · ${answered}`, variant: 'chip',
      pressed: current === 'answers', onClick: () => setSection('answers'),
    });
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <SharedPageActions route={route} onOpenedChat={onOpenedChat} actions={actions} />
      {current === 'preview' ? (
        html ? <SharePreviewFrame html={html} group={group} /> : notice(failed ? (
          <>{t('chat.sharePage.openFailed')}<Button variant="ghost" size="sm" onClick={retry}>{t('chat.sharePage.retry')}</Button></>
        ) : <>{t('chat.sharePage.loading')}<BusyDots /></>)
      ) : current === 'answers' ? <AnswerComparison group={group} html={html} /> : (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-[0.8125rem]">
          <ShareDelivery
            part={{ sessionID: sessionId, callID: callId }}
            page={{ title: group.title, html: '', share: { recipients: [] } }}
            group={group}
            state={state}
            viewer
          />
        </div>
      )}
    </div>
  );
}

function SharePreviewFrame({ html, group }: { html: string; group: SharePageGroup }) {
  const { t, locale } = useI18n();
  const refusal = t('chat.sharePage.preview.noSend');
  const { frameRef, reply } = useReadOnlyPreview(refusal);
  const { currentTheme } = useThemeSystem();
  return (
    <iframe
      ref={frameRef}
      title={group.title || t('chat.sharedPage.untitled')}
      srcDoc={html}
      sandbox="allow-scripts allow-forms"
      referrerPolicy="no-referrer"
      onLoad={() => reply({ source: SHARE_VIEWER_SOURCE, type: 'init', wantsAnswer: group.expectAnswer, locale })}
      className="block min-h-0 w-full flex-1 border-0"
      style={{ colorScheme: currentTheme.metadata.variant }}
    />
  );
}
