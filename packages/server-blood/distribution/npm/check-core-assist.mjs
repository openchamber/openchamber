import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/session-assist', `${name}.js`)));
const { NO_REPLIES, readReplies } = await load('replies');
const replies = [' /run', 'go \n ahead', 'go ahead', 'x'.repeat(501), false, 'wait', 'cancel', 'extra'];
const generated = { replies, quote: ' Proceed? ' };
assert.equal(readReplies(generated, 'Example:\n```md\nProceed?\n```'), NO_REPLIES);
assert.deepEqual(readReplies(generated, '**Proceed?**'), {
  replies: ['go ahead', 'wait', 'cancel'], quote: 'Proceed?', asked: true,
});
assert.deepEqual(readReplies({ replies }, ''), { replies: ['go ahead'], quote: '', asked: false });
assert.deepEqual(readReplies(null, ''), NO_REPLIES);
console.log('Assist quoted questions, fenced text, duplicate replies and command rejection passed.');
