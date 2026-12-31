import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/agent-tool/gated-tools.js')));
assert.deepEqual(api.managedPermissionRules(), []);
const both = api.managedPermissionRules({ includeWorkflow: true, includeControl: true });
assert.deepEqual(both, [
  ...api.managedPermissionRules({ includeWorkflow: true }),
  ...api.managedPermissionRules({ includeControl: true }),
]);
assert.equal(both.length, 2);
assert.ok(both.every(rule => rule.effect === 'deny' && rule.resource === '*'));
assert.ok(api.REPORT_SUBAGENT_HOOK.includes(api.SQUAD_REPORT_HOOK));
assert.ok(api.INTERIM_NOTE_ENTRY.includes('openchamber_interim'));
assert.ok(!api.REPORT_SUBAGENT_HOOK.includes('openchamber_interim'));
assert.ok(api.SQUAD_REPORT_HOOK.includes('Only for missing squad data'));
console.log(createHash('sha256').update(JSON.stringify([api, both])).digest('hex'));
