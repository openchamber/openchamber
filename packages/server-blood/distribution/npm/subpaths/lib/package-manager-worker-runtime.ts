import { parentPort, workerData } from 'node:worker_threads';
import { detectPackageManagerDetails } from './package-manager.js';

if (typeof workerData === 'string') process.argv[1] = workerData;
parentPort?.postMessage(detectPackageManagerDetails());
