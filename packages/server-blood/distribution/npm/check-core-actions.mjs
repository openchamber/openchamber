import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/${name}.js`)));
const actions = await load('openchamber-control/actions');
const { squadActions } = await load('pools/actions');
const { singleActionSchema, multiActionSchema } = await load('agent-tool/action-schema');
const control = multiActionSchema(actions.OPENCHAMBER_AGENT_TOOL_ACTION_DEFINITIONS);
assert.equal(Object.hasOwn(control.property, 'enum'), false);
assert.match(control.normalize, /args\.sessionId.*session\.status/);
assert.deepEqual(multiActionSchema([{ action: 'a.get', description: '' }]).property.enum, ['a.get', 'get']);
assert.equal(actions.OPENCHAMBER_CONTROL_ACTION_DEFINITIONS[4], squadActions[0]);
assert.equal(actions.ACTIONS_BY_TOOL.openchamber, actions.OPENCHAMBER_AGENT_TOOL_ACTIONS);
assert.equal(actions.OPENCHAMBER_AGENT_TOOL_ACTION_DEFINITIONS.includes(squadActions[0]), true);
assert.equal(Object.isFrozen(actions.OPENCHAMBER_CONTROL_ACTION_DEFINITIONS), true);
assert.equal(Object.isFrozen(squadActions), false);
assert.deepEqual(actions.bareActionAliases(['a.x', 'b.x', 'b.y', 'a.y.z', 'a', 'b.a']), { y: 'b.y', 'y.z': 'a.y.z' });
assert.deepEqual(actions.resolveAgentToolAction(' open ', 'openchamber_web'), { action: 'browser.open' });
assert.match(actions.resolveAgentToolAction('browser.open', 'openchamber').error, /Unsupported/);
const results = [actions, singleActionSchema({ action: 'a."x', description: 'description' })];
for (const [tool, names] of Object.entries(actions.ACTIONS_BY_TOOL)) {
  for (const name of names) assert.equal(actions.resolveAgentToolAction(name, tool).action, name);
  results.push(actions.resolveAgentToolAction(null, tool), multiActionSchema(names.map(action => ({
    action, description: actions.AGENT_TOOL_ACTION_TITLES[action],
  }))));
}
console.log(createHash('sha256').update(JSON.stringify(results)).digest('hex'));
