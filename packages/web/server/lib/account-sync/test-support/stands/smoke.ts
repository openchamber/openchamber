import { check, startStand } from '../stand.js';

const stand = await startStand();
try {
  for (const instance of stand.instances) {
    const status = await instance.syncStatus();
    check(status.configured === true, `instance ${instance.name} runs the sync engine`);
  }
} finally {
  await stand.stop();
}
