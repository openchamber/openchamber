import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const parts = {};
for (const name of ['agent-tool/answer-wait-plugin', 'agent-tool/interim-note', 'agent-tool/knowledge-guidance',
  'agent-tool/render-tool', 'session-lead/agent-tool-plugin', 'opencode/external-plugin-connection']) {
  const mod = await import(pathToFileURL(resolve(process.argv[2], `build/server/lib/${name}.js`)));
  for (const [key, value] of Object.entries(mod)) {
    if (key === 'shareFoldBlock') {
      assert.equal(value(null), '');
      parts[key] = [value([]), value(['quote"', 'newline\n']), value(mod.SHARE_FIELDS)];
    } else if (typeof value === 'function') {
      parts[key] = [value(''), value('context.canWait'), value('alpha\n"β"\\${x}')];
    } else parts[key] = value;
  }
}
assert.equal(parts.answerWaitSetup[1].includes('const waiting = context.canWait\n'), true);
assert.equal(parts.answerClosedInChat[2].includes(JSON.stringify('alpha\n"β"\\${x}')), true);
assert.equal(parts.INTERIM_NOTE_HOOK.includes(parts.INTERIM_NOTE_TOOL), true);
assert.match(parts.refusalThrownInScript, /if \(context\.codemode !== true \|\| payload\.ok !== false\) return null/);
assert.equal(parts.BRIDGE_CONNECTION_PLUGIN_HELPERS.includes('OPENCHAMBER_AGENT_TOOL_URL'), true);
console.log(createHash('sha256').update(JSON.stringify(parts)).digest('hex'));
