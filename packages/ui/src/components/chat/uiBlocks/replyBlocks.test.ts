import { describe, expect, test } from 'bun:test';
import type { Message } from '@/lib/opencode/model';
import { collectExtensionBlocks } from './catalog';
import { uiBlockKey } from './answer';
import { judgeReplyBlock, NO_CATALOG, readableReplyText, replyBlocksIn } from './replyBlocks';
import { readReplyAnswerRecord } from './replyAnswer';
import { loadProgramCheck } from './taggedBlocks';

const ask = 'root = Stack([q])\nq = Choice("deploy", ["Yes", "No"], "Deploy now?")';
const display = 'root = Stack([t])\nt = Text("Only information")';

const fenced = (program: string) => `\`\`\`openui-lang\n${program}\n\`\`\``;

describe('readableReplyText', () => {
  // Runs before the program check loads: a preview has no second pass to recover a bare fence in.
  test('a reply that is only blocks reads as their questions, in every form the renderer draws', () => {
    for (const text of [fenced(ask), `\`\`\`openui\n${ask}\n\`\`\``, `<openui-lang>\n${ask}\n</openui-lang>`, `\`\`\`\n${ask}\n\`\`\``]) {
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
  });

  test('a block that cannot be read leaves no code behind', () => {
    expect(readableReplyText(fenced('root = Stack([missing'))).toBe('');
  });
});

describe('replyBlocksIn', () => {
  // The program check is module state: a bare fence recovers only once it has loaded, so this runs before any load.
  test('a closed bare fence is not found on a cold start and is once the program check has loaded', async () => {
    const text = `Pick:\n\`\`\`\n${ask}\n\`\`\``;
    expect(replyBlocksIn(text)).toEqual([]);
    await loadProgramCheck();
    expect(replyBlocksIn(text).map((block) => block.code)).toEqual([`${ask}\n`]);
  });

  test('every form the renderer recovers is a block keyed by its fence body', () => {
    const cases: [string, string][] = [
      ['labelled', `\`\`\`openui-lang\n${ask}\n\`\`\``],
      ['openui', `\`\`\`openui\n${ask}\n\`\`\``],
      ['tag', `<openui-lang>\n${ask}\n</openui-lang>`],
      ['bare tight', '```\nroot=Stack([q])\nq = Choice("deploy", ["Yes", "No"], "Deploy now?")\n```'],
      ['bare spaced', '```\nroot = Stack ([q])\nq = Choice("deploy", ["Yes", "No"], "Deploy now?")\n```'],
      ['unclosed bare', `\`\`\`\n${ask}`],
    ];
    expect(Object.fromEntries(cases.map(([name, text]) => [name, replyBlocksIn(text).length])))
      .toEqual(Object.fromEntries(cases.map(([name]) => [name, 1])));
    for (const [, text] of cases) {
      const [block] = replyBlocksIn(text);
      expect(block.key).toBe(uiBlockKey(block.code));
    }
  });

  test('a language on the first body line keeps the whole body as the key and the program without the label', () => {
    const [block] = replyBlocksIn(`\`\`\`\nopenui-lang\n${ask}\n\`\`\`\n`);
    expect(block.code).toBe(`openui-lang\n${ask}\n`);
    expect(block.program).toBe(`${ask}\n`);
    expect(block.key).toBe(uiBlockKey(`openui-lang\n${ask}\n`));
  });

  test('blocks inside a quote or a list count; a fence inside an outer code fence does not', () => {
    expect(replyBlocksIn(`> \`\`\`openui\n> ${ask.replaceAll('\n', '\n> ')}\n> \`\`\``)).toHaveLength(1);
    expect(replyBlocksIn(`- item\n\n  \`\`\`openui-lang\n  ${ask.replaceAll('\n', '\n  ')}\n  \`\`\``)).toHaveLength(1);
    expect(replyBlocksIn(`\`\`\`\`md\n\`\`\`openui\n${ask}\n\`\`\`\n\`\`\`\``)).toEqual([]);
  });

  test('two blocks come in part order', () => {
    const second = 'root = Stack([q])\nq = Choice("again", ["A"], "Again?")';
    const blocks = replyBlocksIn(`\`\`\`openui-lang\n${ask}\n\`\`\`\ntext\n\`\`\`openui-lang\n${second}\n\`\`\``);
    expect(blocks.map((block) => block.code)).toEqual([`${ask}\n`, `${second}\n`]);
  });

  test('text without a marker is skipped', () => {
    expect(replyBlocksIn('Plain **reply** with `code`.')).toEqual([]);
  });
});

describe('judgeReplyBlock', () => {
  const one = (program: string) => replyBlocksIn(`\`\`\`openui-lang\n${program}\n\`\`\``)[0];
  const frame = collectExtensionBlocks([
    { guestId: 'desk', name: 'DeskPicker', description: 'Picks', args: ['title'], entry: 'p.html', height: 100, answers: true },
  ]);

  test('fields, Buttons and answering frames ask; display-only and broken built-in forms do not', () => {
    expect(judgeReplyBlock(one(ask), NO_CATALOG)).toEqual({ kind: 'asks', title: 'Deploy now?' });
    expect(judgeReplyBlock(one('root = Stack([c])\nc = Card("#12 Login", [Button("Fix now", "primary", "#12")])'), NO_CATALOG))
      .toEqual({ kind: 'asks', title: '#12 Login' });
    expect(judgeReplyBlock(one('root = Stack([b])\nb = Button("Go")'), NO_CATALOG)).toEqual({ kind: 'asks', title: null });
    expect(judgeReplyBlock(one(display), NO_CATALOG)).toEqual({ kind: 'none' });
    expect(judgeReplyBlock(one('root = Stack([missing])\nq = Choice("a", ["A"])'), NO_CATALOG)).toEqual({ kind: 'none' });
  });

  test('the title is the Card holding the first Button or field, else the field question', () => {
    const card = 'root = Stack([c, d])\nc = Card("Rollout", [Choice("when", ["Now", "Later"])])\nd = Card("Other", [Button("Go")])';
    expect(judgeReplyBlock(one(card), NO_CATALOG)).toEqual({ kind: 'asks', title: 'Rollout' });
  });

  test('an answering extension frame beside a broken display-only component waits for the catalog, then lists (salvage)', () => {
    const program = 'root = Stack([pick, chart])\npick = DeskPicker("Which?")\nchart = BarChart(["a"], [Missing])';
    const block = one(program);
    expect(judgeReplyBlock(block, { state: 'checking' })).toEqual({ kind: 'checking' });
    expect(judgeReplyBlock(block, { state: 'unknown' })).toEqual({ kind: 'unknown' });
    expect(judgeReplyBlock(block, { state: 'ready', blocks: frame })).toEqual({ kind: 'asks', title: null });
    expect(judgeReplyBlock(block, NO_CATALOG)).toEqual({ kind: 'none' });
  });

  test('a built-in block never waits on the catalog', () => {
    expect(judgeReplyBlock(one(ask), { state: 'checking' })).toEqual({ kind: 'asks', title: 'Deploy now?' });
    expect(judgeReplyBlock(one(ask), { state: 'unknown' })).toEqual({ kind: 'asks', title: 'Deploy now?' });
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
