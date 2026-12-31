import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = resolve(process.argv[2], 'lib/gitlab/client.js');
const require = createRequire(file);
const { Gitlab } = require('@gitbeaker/rest');
const { createGitLabClient, createGitLabDownloader } = await import(pathToFileURL(file));
assert.equal(createGitLabClient, require(file).createGitLabClient);
const origin = 'https://gitlab.example';
const requests = [];
let failure;
let failedRequest;
const client = createGitLabClient({ origin, token: 'fixture', tokenType: 'oauth', fetch: async request => {
  assert(request instanceof Request);
  assert.equal(request.headers.get('authorization'), 'Bearer fixture');
  assert.equal(request.redirect, 'error');
  requests.push([request.method, request.url, await request.text()]);
  if (failure) {
    failedRequest = request;
    return failure;
  }
  return Response.json(request.method === 'POST' ? { iid: 42 } : []);
} });
assert(client instanceof Gitlab);
await client.MergeRequests.create(1, 'fix', 'main', 'MR', { targetProjectId: 7 });
assert.equal(JSON.parse(requests[0][2]).target_project_id, 7);
await client.MergeRequests.all({ projectId: 1, perPage: 5, page: 2, state: 'opened' });
assert.equal(new URL(requests[1][1]).searchParams.get('per_page'), '5');
failure = Response.json({ message: ['offline'] }, { status: 502 });
await assert.rejects(client.MergeRequests.create(1, 'fix', 'main', 'MR'), error =>
  error.cause.request === failedRequest && error.cause.response === failure && error.cause.description === '["offline"]');
assert.equal(requests.length, 3);
const streamed = new Response('clip', { status: 206 });
const download = createGitLabDownloader({ origin, token: 'fixture', fetch: async request => {
  assert.equal(request.headers.get('range'), 'bytes=0-3');
  if (request.redirect === 'manual') {
    assert.equal(request.headers.get('private-token'), 'fixture');
    return Response.redirect('https://files.example/data');
  }
  assert.equal(request.headers.get('private-token'), null);
  assert.equal(request.redirect, 'error');
  return streamed;
} });
const response = await download('file', { range: 'bytes=0-3' });
assert.equal(response, streamed);
assert.equal(response.body, streamed.body);
assert.equal(await response.text(), 'clip');
await assert.rejects(createGitLabDownloader({ origin, token: 'fixture', fetch: async () =>
  Response.redirect('http://files.example/data') })('file'), /redirected/);
console.log(JSON.stringify(requests));
