import { expect, it } from 'vitest';

import { requestFailureMessage } from './request-failure.js';

it.each([
  ['the time limit itself', new DOMException('The operation timed out.', 'TimeoutError'), new AbortController().signal, 'Request timed out'],
  ['an abort once the limit passed', new DOMException('aborted', 'AbortError'), AbortSignal.abort(), 'Request timed out'],
  ['an abort before it', new DOMException('aborted', 'AbortError'), new AbortController().signal, 'aborted'],
  ['a body that is not JSON', new SyntaxError('Unexpected token'), new AbortController().signal, 'Invalid response from provider'],
  ['a network error', new Error('connect ECONNREFUSED'), new AbortController().signal, 'connect ECONNREFUSED'],
  ['anything else', 'odd', new AbortController().signal, 'Request failed'],
])('names %s', (_name, error, signal, message) => {
  expect(requestFailureMessage(error, signal)).toBe(message);
});
