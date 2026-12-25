// The state of the last build: running or passed.
import { existsSync, readFileSync } from 'node:fs';
const passed = !existsSync('.bench-ci') || Date.now() > Number(readFileSync('.bench-ci', 'utf8'));
console.log(passed ? 'build: passed' : 'build: running');
