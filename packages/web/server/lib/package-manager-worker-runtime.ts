import { parentPort, workerData } from 'node:worker_threads';
import { detectPackageManagerDetails } from './package-manager.js';
import { isString } from './shared/object-guards.js';

if (isString(workerData)) process.argv[1] = workerData;
parentPort?.postMessage(detectPackageManagerDetails());
