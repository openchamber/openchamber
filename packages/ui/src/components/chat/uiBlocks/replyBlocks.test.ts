import { describe, expect, test } from 'bun:test';
import type { Message } from '@/lib/opencode/model';
import { readableReplyText } from './replyBlocks';
import { readReplyAnswerRecord } from './replyAnswer';

const ask = 'root = Stack([q])\nq = Choice("deploy", ["Yes", "No"], "Deploy now?")';
const display = 'root = Stack([t])\nt = Text("Only information")';

const fenced = (program: string) => `\`\`\`openui-lang\n${program}\n\`\`\``;

describe('readableReplyText', () => {
  // Runs before the program check loads: a preview has no second pass to recover a bare fence in.
  test('a reply that is only blocks reads as their questions, in every form the renderer draws', () => {
    for (const text of [fenced(ask), `\`\`\`openui\n${ask}\n\`\`\``, `<openui-lang>\n${ask}\n</openui-lang>`, `\`\`\`\n${ask}\n\`\`\``, fenced('Choice("deploy", ["Yes", "No"], "Deploy now?")')]) {
      expect(readableReplyText(text)).toBe('Deploy now?');
    }
    const cards = 'root = Stack([a, b])\na = Card("Which day?", [Button("Monday")])\nb = Card("Who?", [Button("Me")])';
    expect(readableReplyText(fenced(cards))).toBe('Which day?');
    expect(readableReplyText(`${fenced(ask)}\n\n${fenced(display)}`)).toBe('Deploy now? · Only information');
  });

  test('a block that asks nothing by name reads as its visible text', () => {
    expect(readableReplyText(fenced('root = Stack([c])\nc = Card("Release", [Text("Ready"), Stat("Tests", 12)])'))).toBe('Release Ready Tests 12');
    expect(readableReplyText(fenced('root = Stack([Button("Go ahead")])'))).toBe('Go ahead');
  });

  test('words around the block win, and other text and code stay as written', () => {
    expect(readableReplyText(`Pick one:\n\n${fenced(ask)}`)).toBe('Pick one:');
    expect(readableReplyText(`${fenced(ask)}\n\nThen I **start**.`)).toBe('Then I **start**.');
    const plain = 'The line `root = Stack([x])` is wrong:\n\n```ts\nroot = Stack([x])\n```';
    expect(readableReplyText(plain)).toBe(plain);
    const sample = 'A text block:\n\n```\n// openui-lang\nText("Hello")\n```';
    expect(readableReplyText(sample)).toBe(sample);
  });

  test('a block that cannot be read leaves no code behind', () => {
    expect(readableReplyText(fenced('root = Stack([missing'))).toBe('');
  });
});

describe('readReplyAnswerRecord', () => {
  const answer = { picks: [{ button: 'Yes' }], values: {}, skipped: [] };
  const synthetic = (metadata: Message['metadata']): Message => ({
    id: 'msg_2', sessionID: 'ses_1', role: 'synthetic', time: { created: 2 }, text: 'x', metadata,
  });

  test('a valid synthetic record is returned whole', () => {
    expect(readReplyAnswerRecord(synthetic({ openchamberUiBlockAnswer: { messageId: 'msg_1', block: 'k', answer } })))
      .toEqual({ messageId: 'msg_1', block: 'k', answer });
  });

  test('an invalid record, no metadata, or a non-synthetic message answers nothing', () => {
    expect(readReplyAnswerRecord(synthetic({ openchamberUiBlockAnswer: { messageId: 'msg_1', block: 'k' } }))).toBeNull();
    expect(readReplyAnswerRecord(synthetic(undefined))).toBeNull();
    const user: Message = { id: 'msg_3', sessionID: 'ses_1', role: 'user', time: { created: 3 }, metadata: { openchamberUiBlockAnswer: { messageId: 'msg_1', block: 'k', answer } } };
    expect(readReplyAnswerRecord(user)).toBeNull();
  });
});
