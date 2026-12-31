import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { parseShareRequest, SHARE_TOOL_PARAMETER } = await load('share-pages/share-input');
const { authoredSource, documentOf, readDocumentSource } = await load('share-pages/group-document');
const { OpenChamberControlError } = await load('openchamber-control/error');
const valid = parseShareRequest(JSON.stringify({
  recipients: '"A" <A@example.test>\nBob\nc@example.test', summary: '  one\n   line ',
  plan: { steps: [{ title: ' first ' }, { title: 'second', detail: ' info ', id: 'my-step' }] },
  expectAnswer: 'false', expiresInHours: '2',
}));
assert.deepEqual(valid.recipients[0], { label: 'A', email: 'a@example.test' });
assert.deepEqual(valid.plan[0], { id: 's1', title: 'first', detail: null });
const source = authoredSource({ ...valid, kind: 'plan' }, 'Title');
const doc = documentOf({ documentSource: source }, 'Title', '<p>text</p>');
assert.equal(doc.steps, valid.plan);
assert.equal(doc.steps, doc.source.steps);
assert.equal(readDocumentSource({ format: 'html', text: 'a'.repeat(200001) }).text.length, 200000);
const failures = [];
for (const input of [
  null, '{', {}, { recipients: '[bad' }, { recipients: [''] }, { recipients: ['bill', 'Bill'] },
  { recipients: ['BILl@example.test', 'Name <bill@example.test>'] }, { recipients: ['a <bad>'] },
  { recipients: ['a'.repeat(61)] }, { recipients: ['a'.repeat(318)] }, { recipients: Array(11).fill('a') },
  { recipients: ['a'], message: '  ' }, { recipients: ['a'], summary: 'a'.repeat(201) },
  { recipients: ['a'], plan: { steps: [{ title: 'x' }, { id: 's1', title: 'y' }] } },
  { recipients: ['a'], message: 'test', plan: { steps: [{ title: 'x' }] } },
]) {
  assert.throws(() => parseShareRequest(input), error => {
    assert.ok(error instanceof OpenChamberControlError);
    assert.equal(error.statusCode, 400);
    failures.push(error.message);
    return true;
  });
}
console.log(JSON.stringify({ valid, doc, failures, SHARE_TOOL_PARAMETER }));
