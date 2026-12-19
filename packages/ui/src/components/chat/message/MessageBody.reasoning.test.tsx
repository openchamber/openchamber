import React from 'react';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { OpenCode } from '@opencode/client';
import type { Part } from '@/lib/opencode/model';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import type { TurnGroupingContext } from '../lib/turns/types';

const { default: MessageBody } = await import('./MessageBody');

const unavailable = (): never => { throw new Error('Message rendering must not call runtime APIs'); };
const runtimeApis: RuntimeAPIs = {
  runtime: { platform: 'web', isDesktop: false, isVSCode: false },
  get terminal() { return unavailable(); },
  get git() { return unavailable(); },
  get files() { return unavailable(); },
  get settings() { return unavailable(); },
  get permissions() { return unavailable(); },
  get notifications() { return unavailable(); },
  get sourceControl() { return unavailable(); },
};
const sdk = OpenCode.make({ baseUrl: 'http://localhost', fetch: async () => Response.json([]) });
const context: TurnGroupingContext = {
  turnId: 'turn', isFirstAssistantInTurn: true, isLastAssistantInTurn: true,
  isLatestTurn: true, isWorking: false, hasTools: false, hasReasoning: false,
};
const renderStreamingReasoning = (parts: Part[]) => renderToStaticMarkup(
  <RuntimeAPIContext.Provider value={runtimeApis}>
    <SyncProvider sdk={sdk} directory="">
      <I18nProvider>
        <MessageBody
          messageId="answer" parts={parts} isUser={false} isMessageCompleted={false}
          isMobile={false} copiedCode={null} onCopyCode={() => {}} expandedTools={new Set()}
          onToggleTool={() => {}} onShowPopup={() => {}} streamPhase="streaming" allowAnimation={false}
          hasTextContent={false} showReasoningTraces turnGroupingContext={{ ...context, isWorking: true }}
        />
      </I18nProvider>
    </SyncProvider>
  </RuntimeAPIContext.Provider>,
);
describe('reasoning in a message body', () => {
  test('reasoning takes no space until its first visible text', () => {
    const streaming: Part = { id: 'reasoning', sessionID: 'session', messageID: 'answer', type: 'reasoning', text: '', time: { start: 0 } };
    const ended: Part = { ...streaming, time: { start: 0, end: 1 } };
    const empty = renderStreamingReasoning([]);
    expect(renderStreamingReasoning([streaming])).toBe(empty);
    expect(renderStreamingReasoning([{ ...streaming, text: ' \n\u200b' }])).toBe(empty);
    expect(renderStreamingReasoning([ended])).toBe(empty);
    expect(renderStreamingReasoning([{ ...streaming, text: 'Checking' }])).not.toBe(empty);
  });
});
