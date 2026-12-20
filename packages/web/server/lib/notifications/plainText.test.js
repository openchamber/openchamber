import { describe, expect, it } from 'vitest';

import { markdownToPlainText as uiProjection } from '@openchamber/ui/lib/markdownText';
import { markdownToPlainText as serverProjection } from './plainText.js';

// The server keeps a copy of the chat's projection because it may not import packages/ui.
// Both copies must turn every input into the same text, in both fence modes.
const fixed = [
  'Rename snake_case_name and GRPC_METHOD_CONSTANT.',
  'Match **/*.ts, **then** run.',
  '**Resolve *the path*** first.',
  '__init__ runs first, 2 * 3 * 4.',
  'see [the_text](https://example.com/a_b_c) and ![alt_text](img_x.png)',
  '``a`b`` and `run_task_x`',
  '```ts\nconst snake_case = __init__;\n```\n**Then** run.',
  '```\r\na_b\r\n```\r\n**Then** run.',
  '- ```sh\n  echo ok\n  ```\n**Then** run.',
  '> ```\n> a_b **c**\n> ```\n> **done**',
  '~~~md\n```js\ninner_b\n```\n~~~\nafter',
  'intro\n```\nnever closed **x**',
  '# Heading\n* first\n1. ordered\n---\n<!-- hidden -->text',
  'Summary:\n- parent\n    - child_one\n\t- tabbed\nIntro line\n    - stays literal',
  'literal 0 sentinel and `code_span`',
  `Changed **/*.ts.\n\n\`\`\`py\n${'value_x = 1\n'.repeat(500)}\`\`\`\n\nAll **tests** pass.`,
];

const tokens = ['**', '*', '__', '_', '`', '```', '~~~', '\n', '\r\n', ' ', 'a', 'snake_case', '**/*.ts', '> ', '- ', '# ', '[x](y)', ''];

const generated = () => {
  let seed = 7651;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed;
  };
  return Array.from({ length: 400 }, () => Array.from({ length: 1 + (next() % 24) }, () => tokens[next() % tokens.length]).join(''));
};

describe('server plain-text projection', () => {
  it('matches the chat projection on fixed and generated markdown', () => {
    for (const input of [...fixed, ...generated()]) {
      expect(serverProjection(input), JSON.stringify(input)).toBe(uiProjection(input));
      expect(serverProjection(input, { fences: 'drop' }), JSON.stringify(input)).toBe(uiProjection(input, { fences: 'drop' }));
    }
  });
});
