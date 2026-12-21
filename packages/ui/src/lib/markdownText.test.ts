import { describe, expect, test } from 'bun:test';

import { markdownToPlainText } from './markdownText';

describe('markdownToPlainText', () => {
  test('keeps text the renderer shows literally', () => {
    const cases = [
      ['Rename snake_case_name and GRPC_METHOD_CONSTANT.', 'Rename snake_case_name and GRPC_METHOD_CONSTANT.'],
      ['glob **/*.ts and *.md', 'glob **/*.ts and *.md'],
      ['run 2*3*4 times', 'run 234 times'],
      ['__init__ runs first.', 'init runs first.'],
      ['**bold_with_underscore**', 'bold_with_underscore'],
      ['see [the_text](https://example.com/a_b_c)', 'see the_text'],
      ['![alt_text](img_x.png)', 'alt_text'],
    ];
    for (const [input, expected] of cases) {
      expect(markdownToPlainText(input)).toBe(expected);
    }
  });

  test('unwraps emphasis the renderer applies, including nested runs', () => {
    const cases = [
      ['An _italic_ and **bold** and ***both*** word, plus __strong__ text.', 'An italic and bold and both word, plus strong text.'],
      ['**Key: *reason* here**', 'Key: reason here'],
      ['*a **b** c*', 'a b c'],
      ['**a**_b_', 'ab'],
      ['_a_**b**', 'ab'],
      ['Match **/*.ts, **then** run.', 'Match **/*.ts, then run.'],
      ['*a **b* c**', 'a b c'],
      ['**Resolve *the path*** first.', 'Resolve the path first.'],
      ['****a****', 'a'],
    ];
    for (const [input, expected] of cases) {
      expect(markdownToPlainText(input)).toBe(expected);
    }
  });

  test('keeps code spans and fences verbatim', () => {
    const cases = [
      ['`run_task_x`', 'run_task_x'],
      ['``a`b``', 'a`b'],
      ['```ts\nconst snake_case = __init__; // <!-- keep -->\n```', 'const snake_case = __init__; // <!-- keep -->'],
      ['~~~\nraw_underscore\n~~~', 'raw_underscore'],
      ['code `<!-- hide -->` here', 'code <!-- hide --> here'],
      ['before ```a_b``` after', 'before a_b after'],
      ['````code````', 'code'],
    ];
    for (const [input, expected] of cases) {
      expect(markdownToPlainText(input)).toBe(expected);
    }
  });

  test('keeps a fence nested inside another fence as literal text', () => {
    const nested = '~~~md\n```js\ninner_b\n```\n~~~';
    const kept = markdownToPlainText(nested);
    expect(kept).toBe('```js inner_b ```');
    expect(kept).not.toContain('\uE000');
  });

  test('closes a fence on a CRLF line and formats the prose after it', () => {
    expect(markdownToPlainText('```\r\na_b\r\n```\r\n**Then** run.')).toBe('a_b Then run.');
  });

  test('drops fenced blocks before the source bound, keeping the prose around them', () => {
    const longFence = `\`\`\`py\n${'value_x = load_config(user_id)\n'.repeat(400)}\`\`\``;
    expect(markdownToPlainText(`Changed **/*.ts and snake_case_name.\n\n${longFence}\n\nAll **tests** pass.`, { fences: 'drop' }))
      .toBe('Changed **/*.ts and snake_case_name. All tests pass.');
    expect(markdownToPlainText('Kept `run_task_x`.\r\n~~~\r\ncode\r\n~~~\r\nDone.', { fences: 'drop' })).toBe('Kept run_task_x. Done.');
    expect(markdownToPlainText('- ```sh\n  echo ok\n  ```\n**Then** run.', { fences: 'drop' })).toBe('Then run.');
    expect(markdownToPlainText('intro\n```\nnever closed **x**', { fences: 'drop' })).toBe('intro');
    expect(markdownToPlainText('~~~md\n```js\ninner_b\n```\n~~~\nafter', { fences: 'drop' })).toBe('after');
  });

  test('keeps the body of a fence the source bound cut open', () => {
    expect(markdownToPlainText('```ts\nconst a_b = 1; // <!-- keep -->')).toBe('const a_b = 1; // <!-- keep -->');
    expect(markdownToPlainText('intro\n```\nbody_x **bold**')).toBe('intro body_x **bold**');
  });

  test('reads a fence inside a list item or quote and formats the prose after it', () => {
    expect(markdownToPlainText('- ```sh\n  echo ok\n  ```\n**Then** run.')).toBe('echo ok Then run.');
    expect(markdownToPlainText('> ```\n> a_b **c**\n> ```\n> **done**')).toBe('a_b **c** done');
  });

  test('drops block markers and keeps indented code lines', () => {
    expect(markdownToPlainText('* first step\n* second step\n- third_item\n1. ordered\n> quoted'))
      .toBe('first step second step third_item 1. ordered quoted');
    expect(markdownToPlainText('Exit status:\n2. Retry only on timeout.')).toBe('Exit status: 2. Retry only on timeout.');
    expect(markdownToPlainText('    - indented code item')).toBe('- indented code item');
    expect(markdownToPlainText('* * *')).toBe('');
    expect(markdownToPlainText('Summary:\n- parent\n    - child_one\n    - child two\n\t- tabbed')).toBe('Summary: parent child_one child two tabbed');
    expect(markdownToPlainText('Intro line\n    - stays literal')).toBe('Intro line - stays literal');
  });

  test('keeps a private-use sentinel the text itself contains', () => {
    expect(markdownToPlainText('literal \uE0000\uE000 sentinel and `code_span`'))
      .toBe('literal \uE0000\uE000 sentinel and code_span');
  });

  test('does not stall on long delimiter runs', () => {
    const inputs = [
      '`'.repeat(4000),
      '~'.repeat(4000),
      '`'.repeat(1800) + 'a' + '`'.repeat(1100) + 'a' + '`'.repeat(900),
      'a' + '`'.repeat(4000) + 'b',
      '`'.repeat(2000) + 'a' + '`'.repeat(1999),
    ];
    for (const input of inputs) {
      const started = performance.now();
      markdownToPlainText(input);
      expect(performance.now() - started).toBeLessThan(250);
    }
  });
});
