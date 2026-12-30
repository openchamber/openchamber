import { describe, expect, test } from 'bun:test';
import { readHookResultNotice } from '../../../../web/server/lib/hooks/result-notice';
import { presentHookNotice } from '@/components/chat/message/hookNoticePresentation';
import { HOOK_EVENT_NAMES } from '../hook-events';
import { LOCALES } from '../i18n/runtime';
import { formatMessage } from '../i18n/store';
import { dict } from '../i18n/messages/tr';
import { sessionNoticesI18n } from '../i18n/messages/session-notices.i18n';
import { readHookNotice } from './hook-notice';
import type { Metadata } from './model';

const usage = { version: 1, component: 'hindsight', code: 'usage', recall: 'start', docs: 'updated', memory: 'retained' };
const base = { hookId: 'hook', hookName: 'Hook', scope: 'global', status: 'ok', exitCode: 0 };
const read = (event: string, notice: Metadata, extra: Metadata = {}, card: Metadata = {}) => readHookNotice({
  source: 'openchamber-hooks',
  hookNotice: { event, status: 'ok', outcomes: [{ ...base, notice, ...extra }], ...card },
})!;
const present = (notice: ReturnType<typeof read>) => presentHookNotice(notice, (key, params) => formatMessage(dict, key, params));

describe('hook results', () => {
  test('the server and transcript apply the same v1 event and component boundaries', () => {
    const session = ['PreCompact', 'SessionEnd', 'Interrupt'].map((event) => `${event}:memory`);
    const start = ['guard', 'graph', 'child', 'memory', 'hindsight'].map((name) => `SessionStart:${name}`);
    const prompt = ['UserPromptSubmit:memory', 'UserPromptSubmit:hindsight'];
    const allowed = {
      prepared: [...start, 'PreToolUse:graph'],
      published: prompt,
      checked: [...session, 'SessionStart:memory', 'UserPromptSubmit:question', 'PreToolUse:guard'],
      approval_required: ['PreToolUse:guard'],
      skipped: [...session, ...start, ...prompt, 'PreToolUse:graph', 'Stop:hindsight'],
      no_auto_save: ['Stop:memory'],
      question_pending: ['Stop:question'],
      question_clear: ['Stop:question'],
      checking: ['Stop:hindsight'],
      unverified: ['Stop:hindsight'],
      usage: ['Stop:hindsight'],
      other: [],
    };
    for (const event of HOOK_EVENT_NAMES) {
      for (const component of ['guard', 'graph', 'child', 'memory', 'question', 'hindsight', 'other']) {
        for (const [code, targets] of Object.entries(allowed)) {
          const value = { ...usage, component, code };
          const expected = targets.some((target) => `${event}:${component}` === target)
            ? code === 'usage' ? usage : { version: 1, component, code }
            : undefined;
          expect(readHookResultNotice(event, value)).toEqual(expected);
          expect(read(event, value).outcomes[0].notice).toEqual(expected);
        }
      }
    }
  });

  test('keeps each reason for saving or skipping distinct in Turkish', () => {
    for (const [memory, expected] of Object.entries({
      retained: 'Belleğe kaydedildi', privacy: 'Gizlilik nedeniyle kaydedilmedi', already_recorded: 'Bilgi zaten bellekte kayıtlı',
      no_change: 'Kaydedilecek yeni bilgi yok', failed: 'Belleğe kaydedilemedi', missing: 'Belleğe kayıt durumu bildirilmedi',
    })) {
      expect(present(read('Stop', { ...usage, memory })).title).toBe(expected);
    }
    expect(present(read('Stop', { ...usage, recall: 'failed' })).title).toBe('Bellekte arama yapılamadı');
    expect(present(read('Stop', { ...usage, code: 'checking' })).title).toContain('bekleniyor');
    expect(present(read('Stop', { ...usage, code: 'unverified' })).title).toContain('doğrulanamadı');
    expect(present(read('Stop', { ...usage, recall: 'missing' })).title).toContain('bildirilmedi');
    expect(present(read('Stop', { ...usage, docs: 'missing' })).title).toContain('bildirilmedi');
  });

  test('the most serious usage result leads the Stop card in either order', () => {
    const cases = [
      [{ memory: 'failed' }, 'Belleğe kaydedilemedi'],
      [{ recall: 'failed' }, 'Bellekte arama yapılamadı'],
      [{ memory: 'missing' }, 'Belleğe kayıt durumu bildirilmedi'],
      [{ recall: 'missing' }, 'Bellek aramasının sonucu bildirilmedi'],
      [{ docs: 'missing' }, 'Belgelerin durumu bildirilmedi'],
      [{ memory: 'retained', topic: 'saved-result' }, 'Belleğe kaydedildi: saved-result'],
    ] as const;
    for (const [index, [fields, title]] of cases.entries()) {
      for (const [other] of cases.slice(index + 1)) {
        const first = { ...base, hookId: 'first', hookName: 'First', notice: { ...usage, ...fields } };
        const second = { ...base, hookId: 'second', hookName: 'Second', notice: { ...usage, ...other } };
        for (const outcomes of [[first, second], [second, first]]) {
          const card = present(read('Stop', usage, {}, { outcomes }));
          expect(card.title).toBe(title);
          expect(card.hook.rows.map(row => row.name)).toEqual(outcomes.map(row => row.hookName));
        }
      }
    }
  });

  test('failures, warnings and permission decisions take precedence over success claims', () => {
    const failures: Metadata[] = [{ status: 'error' }, { warning: true, status: 'error' }, { timedOut: true }, { exitCode: 3 }, { status: 'blocked' }];
    for (const fields of failures) {
      const card = read('Stop', usage, fields);
      expect(card.outcomes[0].notice).toBeUndefined();
      expect(present(card).title).not.toContain('kaydedildi');
    }
    expect(present(read('PermissionRequest', usage, {}, { effect: 'deny' })).title).toBe('İzin reddedildi');
    expect(present(read('PermissionRequest', usage, {}, { effect: 'ask' })).title).toBe('Onay istendi');
    expect(present(read('PermissionRequest', usage, {}, { effect: 'allow' })).title).toBe('İzin verildi');
    const conflicting = read('Stop', usage, {}, { outcomes: [
      { ...base, notice: usage }, { ...base, warning: true, status: 'error', notice: usage },
    ] });
    expect(conflicting).toMatchObject({ status: 'error', warning: true });
    expect(present(conflicting).title).toBe('Kanca uyarısı');
    const warning = present(read('PermissionRequest', usage, { warning: true, status: 'error' },
      { effect: 'allow', status: 'error', warning: true }));
    expect(warning.title).toBe('Kanca uyarısı');
    expect(warning.hook.summary).toBe('İzin verildi');
  });

  test('rejects apparent credentials in public labels as well as unrelated metadata', () => {
    const topic = 'sk-abcdefghijklmnop';
    const notice = read('Stop', { ...usage, topic }, { hookName: 'Authorization: private', hookId: 'github_pat_private' });
    expect(JSON.stringify(notice)).not.toContain('private');
    expect(present(notice).title).toBe('Belleğe kaydedildi');
    expect(readHookResultNotice('Stop', { ...usage, topic })).toEqual(usage);
    for (const unsafe of ['api-key-example', 'apikey-fixture-value', 'access-key-fixture-value', 'accesskey-example',
      'privatekey-example', 'secretkey-example', 'github-pat-example', 'private-token-value', 'test-1234567', 'label-abcdefghijklmnopqrstuvwxyz']) {
      expect(readHookResultNotice('Stop', { ...usage, topic: unsafe })).toEqual(usage);
      expect(present(read('Stop', { ...usage, topic: unsafe })).title).toBe('Belleğe kaydedildi');
    }
  });

  test('an observer cannot claim it prevented an operation', () => {
    const veto = { status: 'blocked', exitCode: 2 };
    for (const event of ['PostToolUse', 'SessionStart', 'SubagentStart', 'PreCompact', 'Stop', 'Interrupt', 'SessionEnd', 'ModelRequest', 'ModelResolve']) {
      const result = present(read(event, usage, veto, { status: 'blocked' }));
      expect(result.title).toBe('Kanca başarısız oldu');
      expect(result.hook.rows[0].result).toBe('Kanca başarısız oldu');
    }
    for (const event of ['UserPromptSubmit', 'PreToolUse']) {
      const result = present(read(event, usage, veto, { status: 'blocked' }));
      expect(result.title).toBe('İşlem engellendi');
      expect(result.hook.rows[0].result).toBe('İşlem engellendi');
    }
  });

  test('keeps the count on older Stop summaries, the unsupported warning and actual failure priority', () => {
    const fallback = present(read('Stop', usage, {}, { count: 3, outcomes: [] }));
    expect(fallback.hook.summary).toBe('Çalışan kanca sayısı: 3');
    const row = { ...base, status: 'error', warning: true, exitCode: 2, notice: usage };
    const warning = present(read('Stop', usage, {}, { unsupported: true, outcomes: [row] }));
    expect(warning.title).toBe('Kanca uyarısı');
    expect(warning.hook.summary).toContain('beklemeli soru kartı');
    expect(warning.hook.rows[0].detail).toBeUndefined();
    const failed = present(read('Stop', usage, {}, { unsupported: true, outcomes: [row, { ...base, timedOut: true }] }));
    expect(failed.title).toBe('Kanca zaman aşımına uğradı');
    expect(present(read('PermissionRequest', usage, {}, { unsupported: true, effect: 'allow' })).hook.summary).toBe('İzin verildi');
  });

  test('the same event stages and public topic placeholder exist in every UI language', () => {
    for (const locale of LOCALES) {
      const messages = sessionNoticesI18n[locale];
      expect(messages['chat.sessionNotice.hook.savedTopic']).toContain('{topic}');
      expect(messages['chat.sessionNotice.hook.show']).toContain('{title}');
      expect(messages['chat.sessionNotice.hook.hide']).toContain('{title}');
      for (const event of HOOK_EVENT_NAMES) {
        expect(messages[`chat.sessionNotice.hook.event.${event}`]).not.toContain(event);
      }
      for (const [key, text] of Object.entries(messages)) {
        if (key.startsWith('chat.sessionNotice.hook.')) expect(text.trim()).toBeTruthy();
      }
    }
  });
});
