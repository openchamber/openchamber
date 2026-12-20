import { createInstance, type InstanceConfig } from './instance.js';

const [configJson, crashAt] = process.argv.slice(2);
if (!configJson || !crashAt) throw new Error('Usage: crash-runner.ts <config json> <checkpoint>');
const config: InstanceConfig = JSON.parse(configJson);

const instance = createInstance({
  ...config,
  checkpoint: (point) => {
    if (point === crashAt) process.exit(137);
  },
});
await instance.sync();
process.stdout.write(JSON.stringify(instance.engine.status()));
process.exit(0);
