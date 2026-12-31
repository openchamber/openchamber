import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/agent-tool/${name}.js`)));
const api = await load('action-parameters');
const { SCHEDULE_PARAMETER_NAMES } = await load('schedule-parameters');
const map = api.ACTION_PARAMETER_NAMES;
assert.equal(map.get('schedule.update'), SCHEDULE_PARAMETER_NAMES);
assert.equal(map.get('secret.run'), api.SECRET_RUN_FIELDS);
assert.equal(map.get('browser.close'), map.get('browser.back'));
assert.equal(map.get('schedule.run'), map.get('schedule.delete'));
const guards = {
  isString: value => typeof value === 'string',
  isRecord: value => !!value && typeof value === 'object' && !Array.isArray(value),
};
const schemas = { links: { type: 'array', items: api.LINK_PARAMETER } };
const recommended = action => api.unknownParameterError({ questions: [{ recommended: 'A' }] }, ['questions'],
  { questions: { type: 'array', items: { type: 'object', properties: {} } } }, action, guards);
assert.equal(recommended('lead.digest'), null);
assert.match(recommended('other'), /recommended/);
const error = input => api.unknownParameterError(input, ['links'], schemas, 'lead.digest', guards, ['other']);
assert.equal(error({ links: '[{"url":"x","bad":2}]' }), 'links[0] has no field "bad". Expected fields: url, title, kind, identifier?.');
assert.equal(error({ links: 'malformed', other: false, news: true }), null);
assert.equal(error({ other: [] }), null);
assert.match(error({ other: 0 }), /has no field "other"/);
assert.equal(api.agentOnlyUsageError('memory.read', { wait: true }), null);
const values = [Array.from(map), api.LINK_PARAMETER, error({ links: [{ url: 'a' }, { missing: true }] }),
  api.agentOnlyUsageError('session.send', { lastAssistant: true }),
  api.agentOnlyUsageError('session.messages', { timeout: 0 }), api.agentOnlyUsageError('session.create', { wait: true })];
console.log(createHash('sha256').update(JSON.stringify(values)).digest('hex'));
