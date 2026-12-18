'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const expected = require('./expected.json');

function verify(result, digest) {
  assert.deepEqual(Object.keys(result).sort(), Object.keys(expected).sort());
  return Object.fromEntries(Object.entries(expected).map(([name, hash]) => {
    const {trace, effects} = result[name];
    assert.equal(digest({trace, effects}), hash, `Unexpected sealed ${name} behavior`);
    return [name, {trace, effects}];
  }));
}

async function prepare() {
  for (const key of ['NSH_LAB_SOURCE', 'NSH_LAB_CANDIDATE', 'NSH_LAB_RUN', 'NSH_REPLAY_SCENARIO']) {
    assert.equal(process.env[key], undefined, 'Prepare only the sealed base');
  }
  const {suite, digest} = require('./replay.cjs');
  const baseline = verify(await suite(), digest);
  fs.writeFileSync(path.join(__dirname, 'baseline.json'), JSON.stringify(baseline), {flag:'wx', mode:0o400});
}
if (require.main === module) prepare().catch(error => { console.error(error); process.exitCode = 2; });
module.exports = {verify};
