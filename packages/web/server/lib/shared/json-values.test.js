import { describe, expect, it } from 'vitest';

import { parseJsonFileText, stripByteOrderMark } from './json-values.js';

describe('JSON file text', () => {
  it('parses a file that starts with a byte order mark, and only drops a leading one', () => {
    expect(parseJsonFileText('\uFEFF{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonFileText('{"a":"\uFEFF"}')).toEqual({ a: '\uFEFF' });
    expect(stripByteOrderMark('\uFEFF\uFEFFx')).toBe('\uFEFFx');
    expect(() => parseJsonFileText('\uFEFF')).toThrow();
  });
});
