import { describe, expect, test } from 'bun:test';
import { answerFieldNotes, describeUiBlockAnswer, describeUiBlockReplyAnswer, pageAnswerNamesButton, pageAnswerSummary, stableReplyInputId, uiBlockKey } from './answer';

describe('describeUiBlockAnswer', () => {
  const fields = [
    { name: 'database', label: 'Which database do you use?' },
    { name: 'tags', label: 'Tags' },
    { name: 'notes', label: 'Notes' },
  ];

  test('reads as what the user said: the button, then each filled field', () => {
    expect(describeUiBlockAnswer(fields, { button: 'Send', values: { database: 'PostgreSQL', tags: ['a', 'b'], notes: '  ' } }, 'Note'))
      .toBe('Send\nWhich database do you use? PostgreSQL\nTags: a, b');
  });

  test('the Send button the form adds itself stays out of the summary', () => {
    expect(describeUiBlockAnswer(fields, { button: 'Send', values: { database: 'PostgreSQL' }, note: 'soon' }, 'Note', false))
      .toBe('Which database do you use? PostgreSQL\nNote: soon');
  });

  test('a button value names what the pressed button is about', () => {
    expect(describeUiBlockAnswer(fields, { button: 'Take it', value: '#5931', values: {} }, 'Note')).toBe('Take it · #5931');
  });

  test('the user\'s note comes last under its label', () => {
    expect(describeUiBlockAnswer(fields, { button: 'Minimal fix', values: {}, note: 'add a regression test' }, 'Note'))
      .toBe('Minimal fix\nNote: add a regression test');
  });

  test('a note on a question follows that question, with or without an option chosen', () => {
    expect(describeUiBlockAnswer(fields, { values: { database: 'PostgreSQL' }, notes: { database: 'read replicas too', tags: 'none fit' } }, 'Note'))
      .toBe('Which database do you use? PostgreSQL\nWhich database do you use? · Note: read replicas too\nTags · Note: none fit');
  });

  test('an answer with no button pressed names none', () => {
    expect(describeUiBlockAnswer(fields, { values: {}, note: 'neither, ask the author' }, 'Note')).toBe('Note: neither, ask the author');
  });

  test('a page summary fits the server limit', () => {
    expect(pageAnswerSummary('x'.repeat(800))).toHaveLength(500);
  });
});

describe('pageAnswerNamesButton', () => {
  test('a lone button under fields only sends them; a choice among buttons, or the page\'s only question, is the answer', () => {
    expect(pageAnswerNamesButton(1, 2)).toBe(false);
    expect(pageAnswerNamesButton(0, 2)).toBe(false);
    expect(pageAnswerNamesButton(1, 0)).toBe(true);
    expect(pageAnswerNamesButton(2, 2)).toBe(true);
  });
});

describe('describeUiBlockReplyAnswer', () => {
  test('lists one choice per decision, the fields, and what was left without a choice', () => {
    const text = describeUiBlockReplyAnswer([{ name: 'note', label: 'Note' }], {
      picks: [{ button: 'Take it', value: '#12' }, { button: 'Later', value: '#15' }],
      values: { note: 'by Friday' },
      skipped: ['#18', ''],
    });
    expect(text).toBe([
      'The user answered the UI block in your previous reply:',
      '- #12: Take it',
      '- #15: Later',
      '- Note: by Friday',
      'They sent it without a choice for: #18, the buttons that name no item.',
    ].join('\n'));
  });
});

test('a note goes under its decision, and a note alone answers one', () => {
  const text = describeUiBlockReplyAnswer([], {
    picks: [{ button: 'Take it', value: '#12', note: 'after the release' }, { value: '#15', note: 'ask Yulia first' }],
    values: {},
    skipped: [],
  });
  expect(text).toBe([
    'The user answered the UI block in your previous reply:',
    '- #12: Take it',
    '  Their note: after the release',
    '- #15: no option chosen',
    '  Their note: ask Yulia first',
  ].join('\n'));
});

test('a note on a field goes under it, and a note alone says no option was chosen', () => {
  const text = describeUiBlockReplyAnswer([{ name: 'scope', label: 'Scope' }, { name: 'when', label: 'When?' }], {
    picks: [],
    values: { scope: 'API' },
    notes: { scope: 'only public routes', when: 'after the release' },
    skipped: [],
  });
  expect(text).toBe([
    'The user answered the UI block in your previous reply:',
    '- Scope: API',
    '  Their note: only public routes',
    '- When? no option chosen',
    '  Their note: after the release',
  ].join('\n'));
});

test('only written notes on fields the block has are sent', () => {
  const fields = [{ name: 'scope', label: 'Scope' }, { name: 'when', label: 'When' }];
  expect(answerFieldNotes(fields, new Map([['scope', '  public only '], ['when', '   '], ['gone', 'stale']]))).toEqual({ scope: 'public only' });
  expect(answerFieldNotes(fields, new Map([['when', ' ']]))).toBeUndefined();
});

describe('uiBlockKey', () => {
  test('is stable for a source and differs between sources', () => {
    expect(uiBlockKey('root = Stack([])')).toBe(uiBlockKey('root = Stack([])'));
    expect(uiBlockKey('root = Stack([])')).not.toBe(uiBlockKey('root = Stack([x])'));
  });
});

describe('stableReplyInputId', () => {
  const tabStorage = () => {
    const items = new Map<string, string>();
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => { items.set(key, value); },
    };
  };

  test('a retry after a reload sends the input ID OpenCode may already have admitted', () => {
    const storage = tabStorage();
    let next = 0;
    const create = () => `msg_${++next}`;
    const first = stableReplyInputId('block', storage, new Map(), create);
    const afterReload = stableReplyInputId('block', storage, new Map(), create);
    expect(afterReload).toBe(first);
    expect(stableReplyInputId('other block', storage, new Map(), create)).not.toBe(first);
  });

  test('without usable storage the ID still holds for the page', () => {
    const memory = new Map<string, string>();
    const broken = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    let next = 0;
    const create = () => `msg_${++next}`;
    const first = stableReplyInputId('block', broken, memory, create);
    expect(stableReplyInputId('block', broken, memory, create)).toBe(first);
  });
});
