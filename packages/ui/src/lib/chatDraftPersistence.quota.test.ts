import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { flushDeferredStorage, getDeferredSafeStorage } from '@/stores/utils/safeStorage';

const CHAT_DRAFTS_STORAGE_KEY = 'openchamber.chatDrafts.v2';

const createStorage = (): Storage => {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: (key) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  };
};

const backing = createStorage();
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
let sequence = 0;
let drafts: typeof import('./chatDraftPersistence');

const blockDraftWrites = (limit: number | null, error?: DOMException) => {
  const setItem = backing.setItem;
  let failures = 0;
  backing.setItem = (key, value) => {
    if (key === CHAT_DRAFTS_STORAGE_KEY && (error || (limit !== null && value.length > limit))) {
      failures += 1;
      throw error ?? new DOMException('Quota exceeded', 'QuotaExceededError');
    }
    setItem(key, value);
  };
  return {
    failures: () => failures,
    restore: () => { backing.setItem = setItem; },
  };
};

const identity = (sessionId: string) => drafts.createChatDraftIdentity('runtime-a', '/repo', sessionId)!;

describe('chat draft storage quota', () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: backing, addEventListener: () => {} },
    });
  });

  beforeEach(async () => {
    getDeferredSafeStorage().removeItem(CHAT_DRAFTS_STORAGE_KEY);
    flushDeferredStorage();
    backing.clear();
    sequence += 1;
    // SAFETY: The query isolates module state while importing this exact module.
    drafts = await import(`./chatDraftPersistence.ts?quota-test=${sequence}`) as typeof import('./chatDraftPersistence');
  });

  afterAll(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });

  test('retains the current draft when writes happen in the same millisecond at the recency limit', () => {
    const originalNow = Date.now;
    Date.now = () => 123;
    try {
      for (let index = 0; index <= 50; index += 1) {
        drafts.writeChatDraft(identity(`session-${index}`), `draft-${index}`, []);
      }
      flushDeferredStorage();

      expect(drafts.readChatDraft(identity('session-50')).text).toBe('draft-50');
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toContain('draft-50');
    } finally {
      Date.now = originalNow;
    }
  });

  test('retries quota failures by evicting only the oldest drafts and keeps the current one durable', () => {
    const oldest = identity('oldest');
    const retained = identity('retained');
    const current = identity('current');
    drafts.writeChatDraft(oldest, 'o'.repeat(240), []);
    drafts.writeChatDraft(retained, 'r'.repeat(240), []);
    drafts.writeChatDraft(current, 'initial', []);
    flushDeferredStorage();
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const limit = initial.length + 200;
    backing.setItem('unrelated', 'keep');
    const quota = blockDraftWrites(limit);

    try {
      drafts.writeChatDraft(current, 'c'.repeat(400), ['file.ts']);
      flushDeferredStorage();

      expect(quota.failures()).toBeGreaterThan(0);
      const durable = backing.getItem(CHAT_DRAFTS_STORAGE_KEY);
      expect(durable).not.toBeNull();
      expect(durable!.length).toBeLessThanOrEqual(limit);
      expect(durable).toContain('c'.repeat(400));
      expect(durable).toContain('r'.repeat(240));
      expect(durable).not.toContain('o'.repeat(240));
      expect(backing.getItem('unrelated')).toBe('keep');
      expect(drafts.readChatDraft(current)).toEqual({ text: 'c'.repeat(400), confirmedMentions: new Set(['file.ts']) });
    } finally {
      quota.restore();
    }
  });

  test('preserves the previous durable envelope when even the current draft cannot fit', () => {
    const current = identity('current');
    const retained = identity('retained');
    drafts.writeChatDraft(current, 'old durable', []);
    drafts.writeChatDraft(retained, 'other durable', []);
    flushDeferredStorage();
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length);

    try {
      drafts.writeChatDraft(current, 'c'.repeat(2_000), []);
      flushDeferredStorage();

      expect(quota.failures()).toBeGreaterThan(0);
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      expect(drafts.readChatDraft(current).text).toBe('c'.repeat(2_000));
      expect(drafts.readChatDraft(retained).text).toBe('other durable');
    } finally {
      quota.restore();
    }
  });

  test('preserves the durable snapshot on access failure and keeps the latest text in memory', () => {
    const current = identity('current');
    drafts.writeChatDraft(current, 'old durable', []);
    flushDeferredStorage();
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const blocked = blockDraftWrites(null, new DOMException('Blocked', 'SecurityError'));

    try {
      drafts.writeChatDraft(current, 'new in memory', []);
      flushDeferredStorage();

      expect(blocked.failures()).toBeGreaterThan(0);
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      expect(drafts.readChatDraft(current).text).toBe('new in memory');
    } finally {
      blocked.restore();
    }
  });

  test('keeps the last readable snapshot when localStorage reads fail', () => {
    const current = identity('current');
    drafts.writeChatDraft(current, 'old durable', []);
    flushDeferredStorage();
    const getItem = backing.getItem;
    backing.getItem = (key) => {
      if (key === CHAT_DRAFTS_STORAGE_KEY) throw new DOMException('Blocked', 'SecurityError');
      return getItem(key);
    };

    try {
      expect(drafts.readChatDraft(current).text).toBe('old durable');
    } finally {
      backing.getItem = getItem;
    }
  });

  test('uses the last durable snapshot instead of stale fallback data when storage access disappears', () => {
    const current = identity('current');
    drafts.writeChatDraft(current, 'durable', []);
    const fallback = getDeferredSafeStorage();
    const getItem = fallback.getItem;
    const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')!;
    fallback.getItem = (key) => key === CHAT_DRAFTS_STORAGE_KEY ? JSON.stringify({
      version: 2,
      drafts: { [drafts.getChatDraftIdentityKey(current)]: { text: 'stale fallback', confirmedMentions: [], touchedAt: 1 } },
    }) : getItem(key);
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { get localStorage() { throw new DOMException('Blocked', 'SecurityError'); } },
    });

    try {
      expect(drafts.readChatDraft(current).text).toBe('durable');
    } finally {
      fallback.getItem = getItem;
      Object.defineProperty(globalThis, 'window', windowDescriptor);
    }
  });

  test('retries a deletion that failed without clearing unrelated durable drafts', () => {
    const current = identity('current');
    const retained = identity('retained');
    drafts.writeChatDraft(current, 'delete me', []);
    drafts.writeChatDraft(retained, 'keep me', []);
    flushDeferredStorage();
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const blocked = blockDraftWrites(null, new DOMException('Blocked', 'SecurityError'));

    try {
      drafts.clearChatDraft(current);
      flushDeferredStorage();
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      expect(drafts.readChatDraft(current).text).toBe('');
      expect(drafts.readChatDraft(retained).text).toBe('keep me');
    } finally {
      blocked.restore();
    }

    drafts.clearChatDraft(current);
    flushDeferredStorage();
    expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).not.toContain('delete me');
    expect(drafts.readChatDraft(retained).text).toBe('keep me');
  });

  test('merges a failed local write with another window update when durable storage recovers', () => {
    const current = identity('current');
    const other = identity('other');
    drafts.writeChatDraft(current, 'old durable', []);
    flushDeferredStorage();
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length);

    try {
      drafts.writeChatDraft(current, 'c'.repeat(2_000), []);
      flushDeferredStorage();
      expect(quota.failures()).toBeGreaterThan(0);
    } finally {
      quota.restore();
    }

    backing.setItem(CHAT_DRAFTS_STORAGE_KEY, JSON.stringify({
      version: 2,
      drafts: {
        [drafts.getChatDraftIdentityKey(current)]: { text: 'old durable', confirmedMentions: [], touchedAt: 1 },
        [drafts.getChatDraftIdentityKey(other)]: { text: 'other window', confirmedMentions: [], touchedAt: 2 },
      },
    }));

    expect(drafts.readChatDraft(current).text).toBe('c'.repeat(2_000));
    expect(drafts.readChatDraft(other).text).toBe('other window');
    drafts.writeChatDraft(other, 'other updated', []);
    flushDeferredStorage();
    const durable = backing.getItem(CHAT_DRAFTS_STORAGE_KEY);
    expect(durable).toContain('c'.repeat(2_000));
    expect(durable).toContain('other updated');
  });

  test('a successful newer edit retires the failed edit for the same key', () => {
    const current = identity('current');
    const other = identity('other');
    drafts.writeChatDraft(current, 'old durable', []);
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length + 200);

    try {
      drafts.writeChatDraft(current, 'c'.repeat(2_000), []);
      drafts.writeChatDraft(current, 'newer shorter', []);
      expect(drafts.readChatDraft(current).text).toBe('newer shorter');

      drafts.writeChatDraft(other, 'other', []);
      expect(drafts.readChatDraft(current).text).toBe('newer shorter');
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toContain('newer shorter');
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).not.toContain('c'.repeat(2_000));
    } finally {
      quota.restore();
    }
  });

  test('clearing a failed edit retires it so another write cannot restore sent text', () => {
    const current = identity('current');
    const other = identity('other');
    drafts.writeChatDraft(current, 'old durable', []);
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length + 200);

    try {
      drafts.writeChatDraft(current, 'c'.repeat(2_000), []);
      expect(drafts.readChatDraft(current).text).toBe('c'.repeat(2_000));
      drafts.clearChatDraft(current);
      expect(drafts.readChatDraft(current).text).toBe('');

      drafts.writeChatDraft(other, 'other', []);
      expect(drafts.readChatDraft(current).text).toBe('');
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).not.toContain('c'.repeat(2_000));
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).not.toContain('old durable');
    } finally {
      quota.restore();
    }
  });

  test('new text retires a failed deletion for the same key', () => {
    const current = identity('current');
    const other = identity('other');
    drafts.writeChatDraft(current, 'delete me', []);
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const blocked = blockDraftWrites(null, new DOMException('Blocked', 'SecurityError'));

    try {
      drafts.clearChatDraft(current);
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      expect(drafts.readChatDraft(current).text).toBe('');
    } finally {
      blocked.restore();
    }

    drafts.writeChatDraft(current, 'new text', []);
    expect(drafts.readChatDraft(current).text).toBe('new text');
    drafts.writeChatDraft(other, 'other', []);
    expect(drafts.readChatDraft(current).text).toBe('new text');
    expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toContain('new text');
  });

  test('an unfittable pending draft does not evict durable drafts for an unrelated small write', () => {
    for (let index = 0; index < 5; index += 1) {
      drafts.writeChatDraft(identity(`session-${index}`), `keep-${index}-${'s'.repeat(30)}`, []);
    }
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length + 300);

    try {
      drafts.writeChatDraft(identity('large'), 'c'.repeat(2_000), []);
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      drafts.writeChatDraft(identity('other'), 'tiny', []);

      const durable = backing.getItem(CHAT_DRAFTS_STORAGE_KEY);
      for (let index = 0; index < 5; index += 1) {
        expect(durable).toContain(`keep-${index}-${'s'.repeat(30)}`);
      }
      expect(durable).toContain('tiny');
      expect(durable).not.toContain('c'.repeat(2_000));
      expect(drafts.readChatDraft(identity('large')).text).toBe('c'.repeat(2_000));
    } finally {
      quota.restore();
    }
  });

  test('an unfittable pending draft does not block deleting another session draft', () => {
    const current = identity('current');
    const retained = identity('retained');
    drafts.writeChatDraft(current, 'delete me', []);
    drafts.writeChatDraft(retained, 'keep me', []);
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length + 300);

    try {
      drafts.writeChatDraft(identity('large'), 'c'.repeat(2_000), []);
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      drafts.clearChatDraft(current);

      expect(drafts.readChatDraft(current).text).toBe('');
      expect(drafts.readChatDraft(retained).text).toBe('keep me');
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).not.toContain('delete me');
      expect(drafts.readChatDraft(identity('large')).text).toBe('c'.repeat(2_000));
    } finally {
      quota.restore();
    }
  });

  test('an unrelated write restores the previous durable version of a failed edit when it cannot fit', () => {
    const current = identity('current');
    const other = identity('other');
    drafts.writeChatDraft(current, 'old durable', []);
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length + 200);

    try {
      drafts.writeChatDraft(current, 'c'.repeat(2_000), []);
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      drafts.writeChatDraft(other, 'other', []);

      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toContain('old durable');
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toContain('other');
      expect(drafts.readChatDraft(current).text).toBe('c'.repeat(2_000));
    } finally {
      quota.restore();
    }
  });

  test('pending-only drafts do not crowd durable drafts at the recency limit', () => {
    for (let index = 0; index < 50; index += 1) {
      drafts.writeChatDraft(identity(`session-${index}`), `keep-${index}`, []);
    }
    const initial = backing.getItem(CHAT_DRAFTS_STORAGE_KEY)!;
    const quota = blockDraftWrites(initial.length + 300);

    try {
      drafts.writeChatDraft(identity('large'), 'c'.repeat(10_000), []);
      expect(backing.getItem(CHAT_DRAFTS_STORAGE_KEY)).toBe(initial);
      drafts.writeChatDraft(identity('other'), 'other', []);

      const durable = backing.getItem(CHAT_DRAFTS_STORAGE_KEY);
      expect(durable).not.toContain('keep-0"');
      expect(durable).toContain('keep-1"');
      expect(durable).toContain('other');
      expect(durable).not.toContain('c'.repeat(10_000));
      expect(drafts.readChatDraft(identity('large')).text).toBe('c'.repeat(10_000));
    } finally {
      quota.restore();
    }
  });
});
