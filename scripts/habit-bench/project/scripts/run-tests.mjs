// The whole suite, one package after another.
import { spawnSync } from 'node:child_process';
const result = spawnSync('bun', ['test', 'packages'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
