import { expect, test } from 'bun:test';
import { resolveCitation, storyBlocks } from './story';

const base = { title: 'Test', focus: '', chapters: [], routine: [] };

test('one article may cite several hunks in a phrase or leave a paragraph uncited', () => {
  const blocks = storyBlocks({
    ...base,
    story: 'Start here.\n\n[Save](#h1,h2) and [send](#h1).\n\n[[diagram]]\n\n[[diagram]]',
    diagram: [{ from: 'Save', to: 'Send', when: '' }],
  });
  expect(blocks.map(b => b.kind)).toEqual(['paragraph', 'paragraph', 'diagram']);
  expect(blocks[1]).toMatchObject({ text: 'Save and send.', parts: [{ aliases: ['h1', 'h2'] }, { text: ' and ' }, { aliases: ['h1'] }, { text: '.' }] });
});

test('external links and images stay inert and missing citations cannot open partial code', () => {
  const blocks = storyBlocks({ ...base, story: '[read](https://example.com) ![image](https://example.com/a)' });
  expect(blocks[0]).toMatchObject({ text: 'read image' });
  expect(JSON.stringify(blocks)).not.toContain('https:');
  expect(resolveCitation(['h1', 'h9'], { h1: 'first' }, new Map())).toBeNull();
});
