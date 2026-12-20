import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const luxon: typeof import('luxon') = require('luxon');

export const { DateTime, IANAZone } = luxon;
export type DateTime = import('luxon').DateTime;
